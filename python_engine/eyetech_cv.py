"""
EyeTech — Python + OpenCV + MediaPipe + SciPy + solvePnP + ReportLab Engine
Modul pemrosesan video digital berbasis Python (CLI/Batch) dengan fitur lengkap
yang kompatibel dengan arsitektur EyeTech Web & SQLite backend:
- MediaPipe FaceLandmarker (Tasks API) dengan fallback ke mp.solutions.face_mesh
- EAR & MAR berbasis scipy.spatial.distance.euclidean + temporal EMA smoothing
- Rolling-window PERCLOS (mengabaikan frame tanpa wajah)
- Blink Detection (normal vs berkepanjangan + BPM)
- Deteksi episode Menguap & Kepala Menunduk berkepanjangan (OpenCV solvePnP)
- Validasi 9 kondisi wajah (cahaya, ketajaman Laplacian, jarak, oklusi, gerakan cepat, multi-wajah)
- Klasifikasi multi-indikator & log alert dengan cooldown
- Ekspor JSON, Laporan PDF (ReportLab), simpan langsung ke SQLite, atau kirim ke REST API.

Penggunaan:
    pip install -r python_engine/requirements.txt
    python python_engine/eyetech_cv.py --video path/to/video.mp4 --out output.json --pdf report.pdf --save-db server/eyetech.db
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sqlite3
import time
import urllib.request
import uuid
from collections import deque
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import cv2
import mediapipe as mp
import numpy as np
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from scipy.spatial.distance import euclidean

# Indeks Landmark MediaPipe Face Mesh (468/478 titik)
RIGHT_EYE_EAR = [33, 160, 158, 133, 153, 144]
LEFT_EYE_EAR = [362, 385, 387, 263, 373, 380]
MOUTH_MAR = [78, 81, 13, 311, 308, 402, 14, 178]
FACE_OVAL = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]

# 6 titik kunci 3D wajah kanonis untuk cv2.solvePnP
POSE_LANDMARK_IDS = [1, 152, 263, 33, 287, 57]
MODEL_POINTS_3D = np.array(
    [
        (0.0, 0.0, 0.0),          # Nose tip
        (0.0, -330.0, -65.0),     # Chin
        (-225.0, 170.0, -135.0),  # Left eye left corner
        (225.0, 170.0, -135.0),   # Right eye right corner
        (-150.0, -150.0, -125.0), # Left mouth corner
        (150.0, -150.0, -125.0),  # Right mouth corner
    ],
    dtype=np.float64,
)


@dataclass
class EngineConfig:
    ear_threshold: float = 0.21
    mar_threshold: float = 0.60
    perclos_warning_threshold: float = 15.0
    perclos_drowsy_threshold: float = 28.0
    perclos_window_sec: float = 30.0
    eye_closed_min_duration_sec: float = 1.2
    yawn_min_duration_sec: float = 1.5
    head_pitch_threshold_deg: float = 18.0
    head_droop_min_duration_sec: float = 2.0
    smoothing_alpha: float = 0.45
    alarm_cooldown_sec: float = 8.0
    baseline_pitch: float = 0.0
    sample_fps: float = 0.0  # 0 = gunakan FPS asli video


def compute_ear(pts: List[Tuple[float, float]]) -> float:
    v1 = euclidean(pts[1], pts[5])
    v2 = euclidean(pts[2], pts[4])
    h = euclidean(pts[0], pts[3])
    return float((v1 + v2) / (2.0 * h)) if h > 1e-6 else 0.0


def compute_mar(pts: List[Tuple[float, float]]) -> float:
    v1 = euclidean(pts[1], pts[7])
    v2 = euclidean(pts[2], pts[6])
    v3 = euclidean(pts[3], pts[5])
    h = euclidean(pts[0], pts[4])
    return float((v1 + v2 + v3) / (2.0 * h)) if h > 1e-6 else 0.0


def classify_head_direction(pitch: float, yaw: float, roll: float, pitch_thr: float) -> Tuple[str, bool]:
    is_drooping = pitch >= pitch_thr
    if is_drooping:
        return "Menunduk", True
    if pitch <= -16.0:
        return "Mendongak", False
    if yaw >= 18.0:
        return "Menoleh Kanan", False
    if yaw <= -18.0:
        return "Menoleh Kiri", False
    if roll >= 16.0:
        return "Miring Kanan", False
    if roll <= -16.0:
        return "Miring Kiri", False
    return "Lurus", False


def estimate_head_pose_pnp(
    landmarks, width: int, height: int, baseline_pitch: float = 0.0
) -> Tuple[float, float, float]:
    image_points = np.array(
        [(landmarks[idx].x * width, landmarks[idx].y * height) for idx in POSE_LANDMARK_IDS],
        dtype=np.float64,
    )
    focal_length = float(width)
    center = (width / 2.0, height / 2.0)
    camera_matrix = np.array(
        [[focal_length, 0.0, center[0]], [0.0, focal_length, center[1]], [0.0, 0.0, 1.0]],
        dtype=np.float64,
    )
    dist_coeffs = np.zeros((4, 1))
    ok, rvec, _ = cv2.solvePnP(
        MODEL_POINTS_3D, image_points, camera_matrix, dist_coeffs, flags=cv2.SOLVEPNP_ITERATIVE
    )
    if not ok:
        return 0.0, 0.0, 0.0
    rmat, _ = cv2.Rodrigues(rvec)
    angles, _, _, _, _, _ = cv2.RQDecomp3x3(rmat)
    pitch, yaw, roll = float(angles[0]) - baseline_pitch, float(angles[1]), float(angles[2])
    return (
        round(max(-60.0, min(60.0, pitch)), 1),
        round(max(-70.0, min(70.0, yaw)), 1),
        round(max(-60.0, min(60.0, roll)), 1),
    )


def inspect_face_validation(
    frame_bgr: np.ndarray,
    face_count: int,
    bounds: Optional[Tuple[float, float, float, float]],
    raw_ear: float,
    prev_center: Optional[Tuple[float, float]],
    prev_ear: Optional[float],
) -> Tuple[dict, Optional[Tuple[float, float]], Optional[float]]:
    h, w = frame_bgr.shape[:2]
    issues: List[str] = []

    if bounds is not None:
        rx1 = max(0, int(bounds[0] * w))
        ry1 = max(0, int(bounds[1] * h))
        rx2 = min(w, max(rx1 + 16, int(bounds[2] * w)))
        ry2 = min(h, max(ry1 + 16, int(bounds[3] * h)))
        roi = frame_bgr[ry1:ry2, rx1:rx2]
    else:
        roi = frame_bgr[h // 5 : (h * 4) // 5, w // 4 : (w * 3) // 4]

    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY) if roi.size > 0 else cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    brightness = round(float(np.mean(gray)), 1)
    sharpness = round(float(cv2.Laplacian(gray, cv2.CV_64F).var()), 1)

    if face_count == 0 or bounds is None:
        issues.append("no_face")
        if brightness < 42:
            issues.append("too_dark")
        return {
            "isValid": False,
            "faceCount": 0,
            "issues": issues,
            "brightness": brightness,
            "sharpness": sharpness,
            "faceSizeRatio": 0.0,
        }, None, None

    if face_count > 1:
        issues.append("multiple_faces")

    face_w = max(0.0, bounds[2] - bounds[0])
    face_h = max(0.0, bounds[3] - bounds[1])
    size_ratio = round(max(face_w, face_h), 3)

    if face_w < 0.11 and face_h < 0.15:
        issues.append("too_far")
    elif face_w > 0.78 or face_h > 0.88:
        issues.append("too_close")

    if bounds[0] < 0.015 or bounds[1] < 0.015 or bounds[2] > 0.985 or bounds[3] > 0.985:
        issues.append("partially_occluded")
    if brightness < 45:
        issues.append("too_dark")
    if sharpness < 18:
        issues.append("blurry")

    center = ((bounds[0] + bounds[2]) / 2.0, (bounds[1] + bounds[3]) / 2.0)
    if prev_center is not None and math.hypot(center[0] - prev_center[0], center[1] - prev_center[1]) > 0.085:
        issues.append("fast_motion")
    if prev_ear is not None and abs(raw_ear - prev_ear) > 0.24:
        issues.append("unstable_landmarks")

    return {
        "isValid": len(issues) == 0,
        "faceCount": face_count,
        "issues": issues,
        "brightness": brightness,
        "sharpness": sharpness,
        "faceSizeRatio": size_ratio,
    }, center, raw_ear


def classify_vigilance_state(
    face_detected: bool,
    eye_closed_dur: float,
    rolling_perclos: float,
    yawn_count_recent: int,
    is_yawning: bool,
    head_droop_dur: float,
    prolonged_eye_count: int,
    cfg: EngineConfig,
) -> Tuple[str, List[str]]:
    if not face_detected:
        return "NO_FACE", ["Wajah tidak terdeteksi — periode diabaikan dari evaluasi kantuk."]

    reasons: List[str] = []
    points = 0.0

    prolonged_eye = eye_closed_dur >= cfg.eye_closed_min_duration_sec
    severe_eye = eye_closed_dur >= cfg.eye_closed_min_duration_sec * 1.7
    if severe_eye:
        points += 3.0
        reasons.append(f"Penutupan mata berkepanjangan ({eye_closed_dur:.1f}s)")
    elif prolonged_eye:
        points += 2.0
        reasons.append(f"Mata tertutup melebihi ambang durasi ({eye_closed_dur:.1f}s)")

    if rolling_perclos >= cfg.perclos_drowsy_threshold:
        points += 3.0
        reasons.append(f"PERCLOS tinggi ({rolling_perclos:.1f}% ≥ {cfg.perclos_drowsy_threshold}%)")
    elif rolling_perclos >= cfg.perclos_warning_threshold:
        points += 1.5
        reasons.append(f"PERCLOS meningkat ({rolling_perclos:.1f}% ≥ {cfg.perclos_warning_threshold}%)")

    if yawn_count_recent >= 2:
        points += 2.0
        reasons.append(f"Indikasi menguap berulang ({yawn_count_recent} kali)")
    elif yawn_count_recent == 1 or is_yawning:
        points += 1.0
        reasons.append("Terdeteksi aktivitas menguap (indikator awal)")

    if head_droop_dur >= cfg.head_droop_min_duration_sec:
        points += 1.5
        reasons.append(f"Kepala menunduk berkepanjangan ({head_droop_dur:.1f}s)")

    if prolonged_eye_count >= 2:
        points += 1.5
        reasons.append(f"Episode mata tertutup berulang ({prolonged_eye_count} kali)")

    if (
        points >= 4.0
        or (prolonged_eye and rolling_perclos >= cfg.perclos_drowsy_threshold)
        or (
            severe_eye
            and (
                yawn_count_recent >= 1
                or head_droop_dur >= cfg.head_droop_min_duration_sec
                or rolling_perclos >= cfg.perclos_warning_threshold
            )
        )
    ):
        return "DROWSINESS_DETECTED", reasons

    if points >= 1.5 or prolonged_eye or yawn_count_recent >= 2:
        return "WARNING", reasons or ["Peningkatan gejala awal kelelahan terdeteksi."]

    return "NORMAL", ["EAR, MAR, PERCLOS, dan orientasi kepala berada dalam batas normal."]


class _LandmarkerWrapper:
    """Abstraksi seragam untuk MediaPipe Tasks FaceLandmarker dan legacy Solutions FaceMesh."""

    def __init__(self, model_path: Optional[str]):
        self.mode = "tasks"
        self.landmarker = None
        self.solutions_mesh = None

        resolved_model = model_path
        if not resolved_model:
            default_task = Path(__file__).resolve().parent.parent / "public" / "mediapipe" / "face_landmarker.task"
            if default_task.exists():
                resolved_model = str(default_task)

        if hasattr(mp, "tasks") and hasattr(mp.tasks, "vision") and resolved_model and os.path.exists(resolved_model):
            base_opts = mp.tasks.BaseOptions(model_asset_path=resolved_model)
            options = mp.tasks.vision.FaceLandmarkerOptions(
                base_options=base_opts,
                running_mode=mp.tasks.vision.RunningMode.VIDEO,
                num_faces=2,
                min_face_detection_confidence=0.45,
                min_face_presence_confidence=0.45,
                min_tracking_confidence=0.45,
            )
            self.landmarker = mp.tasks.vision.FaceLandmarker.create_from_options(options)
        elif hasattr(mp, "solutions") and hasattr(mp.solutions, "face_mesh"):
            self.mode = "solutions"
            self.solutions_mesh = mp.solutions.face_mesh.FaceMesh(
                max_num_faces=2,
                refine_landmarks=True,
                min_detection_confidence=0.45,
                min_tracking_confidence=0.45,
            )
        else:
            raise RuntimeError(
                "Tidak ditemukan MediaPipe FaceLandmarker model (.task) maupun mp.solutions.face_mesh."
            )

    def detect(self, rgb_frame: np.ndarray, timestamp_ms: int):
        if self.mode == "tasks" and self.landmarker is not None:
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
            res = self.landmarker.detect_for_video(mp_image, timestamp_ms)
            return res.face_landmarks or []
        if self.solutions_mesh is not None:
            res = self.solutions_mesh.process(rgb_frame)
            return [fl.landmark for fl in (res.multi_face_landmarks or [])]
        return []

    def close(self):
        if self.landmarker is not None:
            self.landmarker.close()
        if self.solutions_mesh is not None:
            self.solutions_mesh.close()


def analyze_video(
    video_path: str,
    cfg: EngineConfig = EngineConfig(),
    model_path: Optional[str] = None,
    profile_id: str = "default",
) -> dict:
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Tidak dapat membuka video: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    target_fps = cfg.sample_fps if cfg.sample_fps > 0 else fps
    frame_stride = max(1, int(round(fps / max(1.0, min(fps, target_fps)))))
    effective_fps = fps / frame_stride
    dt_est = 1.0 / max(1.0, effective_fps)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    file_size = os.path.getsize(video_path) if os.path.exists(video_path) else 0

    session_id = f"PY-{datetime.now().strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:4].upper()}"
    started_at = datetime.now(timezone.utc).isoformat()
    t0 = time.perf_counter()

    detector = _LandmarkerWrapper(model_path)
    frames: List[dict] = []
    perclos_win: deque = deque()
    ema_ear: Optional[float] = None
    ema_mar: Optional[float] = None
    prev_center: Optional[Tuple[float, float]] = None
    prev_ear: Optional[float] = None

    try:
        idx = 0
        sampled_idx = 0
        while True:
            ret, frame = cap.read()
            if not ret:
                break
            if idx % frame_stride != 0:
                idx += 1
                continue

            ts = idx / fps
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            faces = detector.detect(rgb, max(1, int(round(ts * 1000)) + 1))
            face_count = len(faces)

            if face_count == 0 or len(faces[0]) < 400:
                ema_ear, ema_mar = None, None
                val, prev_center, prev_ear = inspect_face_validation(
                    frame, 0, None, 0.0, prev_center, prev_ear
                )
                frames.append({
                    "frameIndex": sampled_idx,
                    "timestamp": round(ts, 3),
                    "faceDetected": False,
                    "faceCount": 0,
                    "leftEar": 0.0,
                    "rightEar": 0.0,
                    "rawEar": 0.0,
                    "ear": 0.0,
                    "rawMar": 0.0,
                    "mar": 0.0,
                    "rollingPerclos": 0.0,
                    "headPose": {"pitch": 0.0, "yaw": 0.0, "roll": 0.0, "direction": "Lurus", "isDrooping": False},
                    "validation": val,
                    "isEyeClosed": False,
                    "isMouthOpen": False,
                    "isDrowsyEyeEvent": False,
                    "isYawnEvent": False,
                    "isHeadDroopEvent": False,
                    "eyeClosedDurationSec": 0.0,
                    "vigilanceStatus": "NO_FACE",
                    "classificationReasons": ["Wajah tidak terdeteksi."],
                    "status": "no_face",
                })
                sampled_idx += 1
                idx += 1
                continue

            lms = faces[0]
            r_pts = [(lms[i].x * width, lms[i].y * height) for i in RIGHT_EYE_EAR]
            l_pts = [(lms[i].x * width, lms[i].y * height) for i in LEFT_EYE_EAR]
            m_pts = [(lms[i].x * width, lms[i].y * height) for i in MOUTH_MAR]

            right_ear = compute_ear(r_pts)
            left_ear = compute_ear(l_pts)
            raw_ear = (right_ear + left_ear) / 2.0
            raw_mar = compute_mar(m_pts)

            a = max(0.15, min(0.95, cfg.smoothing_alpha))
            ema_ear = raw_ear if ema_ear is None else a * raw_ear + (1.0 - a) * ema_ear
            ema_mar = raw_mar if ema_mar is None else a * raw_mar + (1.0 - a) * ema_mar

            xs = [lms[i].x for i in FACE_OVAL]
            ys = [lms[i].y for i in FACE_OVAL]
            bounds = (min(xs), min(ys), max(xs), max(ys))
            val, prev_center, prev_ear = inspect_face_validation(
                frame, face_count, bounds, raw_ear, prev_center, prev_ear
            )

            pitch, yaw, roll = estimate_head_pose_pnp(lms, width, height, cfg.baseline_pitch)
            direction, is_drooping = classify_head_direction(pitch, yaw, roll, cfg.head_pitch_threshold_deg)

            is_closed = ema_ear < cfg.ear_threshold
            is_open_mouth = ema_mar > cfg.mar_threshold

            perclos_win.append((ts, is_closed))
            while perclos_win and ts - perclos_win[0][0] > cfg.perclos_window_sec:
                perclos_win.popleft()
            rolling_perclos = round((sum(1 for _, c in perclos_win if c) / len(perclos_win)) * 100.0, 1)

            oval_step = max(1, len(FACE_OVAL) // 18)
            face_oval_pts = [
                {"x": round(float(lms[i].x), 3), "y": round(float(lms[i].y), 3)}
                for i in FACE_OVAL[::oval_step]
            ]

            frames.append({
                "frameIndex": sampled_idx,
                "timestamp": round(ts, 3),
                "faceDetected": True,
                "faceCount": face_count,
                "leftEar": round(left_ear, 4),
                "rightEar": round(right_ear, 4),
                "rawEar": round(raw_ear, 4),
                "ear": round(ema_ear, 4),
                "rawMar": round(raw_mar, 4),
                "mar": round(ema_mar, 4),
                "rollingPerclos": rolling_perclos,
                "headPose": {
                    "pitch": pitch,
                    "yaw": yaw,
                    "roll": roll,
                    "direction": direction,
                    "isDrooping": is_drooping,
                },
                "validation": val,
                "isEyeClosed": is_closed,
                "isMouthOpen": is_open_mouth,
                "isDrowsyEyeEvent": False,
                "isYawnEvent": False,
                "isHeadDroopEvent": False,
                "eyeClosedDurationSec": 0.0,
                "vigilanceStatus": "NORMAL",
                "classificationReasons": [],
                "status": "normal",
                "noseTip": {"x": round(float(lms[1].x), 4), "y": round(float(lms[1].y), 4)},
                "headBounds": {
                    "minX": round(bounds[0], 4),
                    "minY": round(bounds[1], 4),
                    "maxX": round(bounds[2], 4),
                    "maxY": round(bounds[3], 4),
                },
                "faceOvalPoints": face_oval_pts,
            })
            sampled_idx += 1
            idx += 1
    finally:
        detector.close()
        cap.release()

    elapsed = max(0.05, time.perf_counter() - t0)
    ended_at = datetime.now(timezone.utc).isoformat()
    duration_sec = round(frames[-1]["timestamp"] + dt_est, 2) if frames else 0.0

    # Post-processing temporal: Blink, Eye Closure, Yawn, Head Droop, Alert Cooldown
    blinks: List[dict] = []
    events: List[dict] = []
    alerts: List[dict] = []

    eye_run_start: Optional[int] = None
    for i, f in enumerate(frames):
        if f["faceDetected"] and f["isEyeClosed"]:
            if eye_run_start is None:
                eye_run_start = i
            f["eyeClosedDurationSec"] = round(f["timestamp"] - frames[eye_run_start]["timestamp"] + dt_est, 2)
        else:
            if eye_run_start is not None:
                st, et = frames[eye_run_start]["timestamp"], frames[i - 1]["timestamp"] + dt_est
                dur = max(dt_est, et - st)
                min_ear = min(frames[k]["ear"] for k in range(eye_run_start, i))
                prolonged = dur >= cfg.eye_closed_min_duration_sec
                if dur >= 0.06:
                    blinks.append({"id": f"blink-{st:.2f}", "startTime": round(st, 2), "endTime": round(et, 2), "duration": round(dur, 2), "minEar": round(min_ear, 3), "isProlonged": prolonged})
                if prolonged:
                    for k in range(eye_run_start, i):
                        frames[k]["isDrowsyEyeEvent"] = True
                    events.append({"id": f"eye-{st:.2f}", "type": "eye_closure", "label": "Mata Tertutup Berkepanjangan", "startTime": round(st, 2), "endTime": round(et, 2), "duration": round(dur, 2), "peakValue": round(min_ear, 3), "metricUnit": "EAR", "severity": "Tinggi" if dur >= 2.5 else ("Sedang" if dur >= 1.6 else "Ringan")})
                eye_run_start = None
    if eye_run_start is not None:
        st, et = frames[eye_run_start]["timestamp"], frames[-1]["timestamp"] + dt_est
        dur = max(dt_est, et - st)
        min_ear = min(frames[k]["ear"] for k in range(eye_run_start, len(frames)))
        prolonged = dur >= cfg.eye_closed_min_duration_sec
        if dur >= 0.06:
            blinks.append({"id": f"blink-{st:.2f}", "startTime": round(st, 2), "endTime": round(et, 2), "duration": round(dur, 2), "minEar": round(min_ear, 3), "isProlonged": prolonged})
        if prolonged:
            for k in range(eye_run_start, len(frames)):
                frames[k]["isDrowsyEyeEvent"] = True
            events.append({"id": f"eye-{st:.2f}", "type": "eye_closure", "label": "Mata Tertutup Berkepanjangan", "startTime": round(st, 2), "endTime": round(et, 2), "duration": round(dur, 2), "peakValue": round(min_ear, 3), "metricUnit": "EAR", "severity": "Tinggi" if dur >= 2.5 else "Sedang"})

    yawn_start: Optional[int] = None
    for i, f in enumerate(frames):
        if f["faceDetected"] and f["isMouthOpen"]:
            if yawn_start is None:
                yawn_start = i
        elif yawn_start is not None:
            st, et = frames[yawn_start]["timestamp"], frames[i - 1]["timestamp"] + dt_est
            dur = max(dt_est, et - st)
            if dur >= cfg.yawn_min_duration_sec:
                max_mar = max(frames[k]["mar"] for k in range(yawn_start, i))
                for k in range(yawn_start, i):
                    frames[k]["isYawnEvent"] = True
                events.append({"id": f"yawn-{st:.2f}", "type": "yawn", "label": "Indikasi Menguap (Yawning)", "startTime": round(st, 2), "endTime": round(et, 2), "duration": round(dur, 2), "peakValue": round(max_mar, 3), "metricUnit": "MAR", "severity": "Tinggi" if dur >= 3.2 or max_mar >= 0.85 else "Sedang"})
            yawn_start = None
    if yawn_start is not None:
        st, et = frames[yawn_start]["timestamp"], frames[-1]["timestamp"] + dt_est
        dur = max(dt_est, et - st)
        if dur >= cfg.yawn_min_duration_sec:
            max_mar = max(frames[k]["mar"] for k in range(yawn_start, len(frames)))
            for k in range(yawn_start, len(frames)):
                frames[k]["isYawnEvent"] = True
            events.append({"id": f"yawn-{st:.2f}", "type": "yawn", "label": "Indikasi Menguap (Yawning)", "startTime": round(st, 2), "endTime": round(et, 2), "duration": round(dur, 2), "peakValue": round(max_mar, 3), "metricUnit": "MAR", "severity": "Sedang"})

    droop_start: Optional[int] = None
    for i, f in enumerate(frames):
        if f["faceDetected"] and f["headPose"]["isDrooping"]:
            if droop_start is None:
                droop_start = i
        elif droop_start is not None:
            st, et = frames[droop_start]["timestamp"], frames[i - 1]["timestamp"] + dt_est
            dur = max(dt_est, et - st)
            if dur >= cfg.head_droop_min_duration_sec:
                max_pitch = max(frames[k]["headPose"]["pitch"] for k in range(droop_start, i))
                for k in range(droop_start, i):
                    frames[k]["isHeadDroopEvent"] = True
                events.append({"id": f"head-{st:.2f}", "type": "head_droop", "label": "Kepala Menunduk Berkepanjangan", "startTime": round(st, 2), "endTime": round(et, 2), "duration": round(dur, 2), "peakValue": round(max_pitch, 1), "metricUnit": "DEG", "severity": "Tinggi" if dur >= 3.5 else "Sedang"})
            droop_start = None
    if droop_start is not None:
        st, et = frames[droop_start]["timestamp"], frames[-1]["timestamp"] + dt_est
        dur = max(dt_est, et - st)
        if dur >= cfg.head_droop_min_duration_sec:
            max_pitch = max(frames[k]["headPose"]["pitch"] for k in range(droop_start, len(frames)))
            for k in range(droop_start, len(frames)):
                frames[k]["isHeadDroopEvent"] = True
            events.append({"id": f"head-{st:.2f}", "type": "head_droop", "label": "Kepala Menunduk Berkepanjangan", "startTime": round(st, 2), "endTime": round(et, 2), "duration": round(dur, 2), "peakValue": round(max_pitch, 1), "metricUnit": "DEG", "severity": "Sedang"})

    events.sort(key=lambda e: e["startTime"])

    status_dist = {"normal": 0, "eyes_closed": 0, "yawning": 0, "drowsy_both": 0, "no_face": 0}
    last_alert_ts = -999.0
    cur_droop_ts: Optional[float] = None

    for f in frames:
        if not f["faceDetected"]:
            status_dist["no_face"] += 1
            cur_droop_ts = None
            continue

        if f["headPose"]["isDrooping"]:
            if cur_droop_ts is None:
                cur_droop_ts = f["timestamp"]
            droop_dur = f["timestamp"] - cur_droop_ts + dt_est
        else:
            cur_droop_ts = None
            droop_dur = 0.0

        recent_yawns = sum(1 for e in events if e["type"] == "yawn" and e["startTime"] <= f["timestamp"] <= e["startTime"] + 120)
        recent_eyes = sum(1 for e in events if e["type"] == "eye_closure" and e["startTime"] <= f["timestamp"] <= e["startTime"] + 120)

        v_status, reasons = classify_vigilance_state(
            True, f["eyeClosedDurationSec"], f["rollingPerclos"], recent_yawns, f["isYawnEvent"], droop_dur, recent_eyes, cfg
        )
        f["vigilanceStatus"] = v_status
        f["classificationReasons"] = reasons

        if f["isDrowsyEyeEvent"] and f["isYawnEvent"]:
            f_status = "drowsy_both"
        elif f["isDrowsyEyeEvent"] or f["isEyeClosed"]:
            f_status = "eyes_closed"
        elif f["isYawnEvent"]:
            f_status = "yawning"
        else:
            f_status = "normal"
        f["status"] = f_status
        status_dist[f_status] += 1

        if v_status in ("WARNING", "DROWSINESS_DETECTED") and (f["timestamp"] - last_alert_ts >= cfg.alarm_cooldown_sec):
            last_alert_ts = f["timestamp"]
            alerts.append({
                "id": f"alert-{len(alerts) + 1}-{f['timestamp']:.2f}",
                "sessionId": session_id,
                "timestampSec": round(f["timestamp"], 2),
                "occurredAt": datetime.now(timezone.utc).isoformat(),
                "level": v_status,
                "message": "PERHATIAN! Indikasi kantuk terdeteksi." if v_status == "DROWSINESS_DETECTED" else "Peringatan: Indikasi awal kantuk.",
                "reasons": reasons,
                "ear": f["ear"],
                "mar": f["mar"],
                "perclos": f["rollingPerclos"],
                "pitch": f["headPose"]["pitch"],
            })

    face_frames = [f for f in frames if f["faceDetected"]]
    n_face = len(face_frames)
    n_total = len(frames)
    closed_frames = sum(1 for f in face_frames if f["isEyeClosed"])
    yawn_frames = sum(1 for f in face_frames if f["isYawnEvent"])

    perclos = round((closed_frames / n_face) * 100.0, 1) if n_face else 0.0
    max_perclos = max((f["rollingPerclos"] for f in face_frames), default=0.0)
    avg_rolling_perclos = round(sum(f["rollingPerclos"] for f in face_frames) / n_face, 1) if n_face else 0.0

    normal_blinks = [b for b in blinks if not b["isProlonged"]]
    obs_min = max(1.0 / 60.0, (n_face * dt_est) / 60.0)
    bpm = round(len(normal_blinks) / obs_min, 1)
    avg_blink_dur = round(sum(b["duration"] for b in normal_blinks) / len(normal_blinks), 2) if normal_blinks else 0.0

    eye_ev_count = sum(1 for e in events if e["type"] == "eye_closure")
    yawn_ev_count = sum(1 for e in events if e["type"] == "yawn")
    droop_ev_count = sum(1 for e in events if e["type"] == "head_droop")

    score = min(
        100,
        round(
            min(45.0, max(perclos, max_perclos * 0.7) * 1.35)
            + min(30.0, eye_ev_count * 14.0)
            + min(20.0, yawn_ev_count * 9.0)
            + min(15.0, droop_ev_count * 8.0)
        ),
    )

    drowsy_alerts = sum(1 for a in alerts if a["level"] == "DROWSINESS_DETECTED")
    warn_alerts = sum(1 for a in alerts if a["level"] == "WARNING")

    if n_face == 0:
        final_status, final_level = "NO_FACE", "Normal"
        rec = "Wajah subjek tidak terdeteksi pada video."
        final_reasons = ["Wajah tidak terdeteksi pada seluruh frame video."]
    elif (
        drowsy_alerts > 0
        or score >= 55
        or (eye_ev_count >= 2 and (perclos >= cfg.perclos_warning_threshold or yawn_ev_count >= 1))
        or perclos >= cfg.perclos_drowsy_threshold
    ):
        final_status, final_level = "DROWSINESS_DETECTED", "Drowsiness Detected"
        rec = "PERHATIAN! Sistem mendeteksi indikasi kantuk kuat. Segera istirahat minimal 15-30 menit."
        final_reasons = [f"PERCLOS {perclos}% (maks {max_perclos}%), {eye_ev_count}x mata tertutup lama, {yawn_ev_count}x menguap."]
    elif warn_alerts > 0 or score >= 20 or eye_ev_count >= 1 or yawn_ev_count >= 2 or droop_ev_count >= 1:
        final_status, final_level = "WARNING", "Warning"
        rec = "Peringatan: Terdapat indikasi awal kantuk. Disarankan mengambil jeda istirahat singkat."
        final_reasons = [f"Indikasi awal: {eye_ev_count}x mata tertutup lama, {yawn_ev_count}x menguap, {droop_ev_count}x kepala menunduk."]
    else:
        final_status, final_level = "NORMAL", "Normal"
        rec = "Kondisi pengguna terpantau normal."
        final_reasons = ["Seluruh indikator berada dalam rentang normal."]

    summary = {
        "sessionId": session_id,
        "profileId": profile_id,
        "detectionMethod": "upload_video",
        "startedAt": started_at,
        "endedAt": ended_at,
        "videoName": os.path.basename(video_path),
        "videoSizeBytes": file_size,
        "videoWidth": width,
        "videoHeight": height,
        "videoDuration": duration_sec,
        "processingFps": round(n_total / elapsed, 1),
        "processingTimeSec": round(elapsed, 2),
        "analyzedAt": ended_at,
        "totalFramesAnalyzed": n_total,
        "faceDetectedFrames": n_face,
        "faceDetectionRate": round((n_face / n_total) * 100.0, 1) if n_total else 0.0,
        "avgEar": round(sum(f["ear"] for f in face_frames) / n_face, 3) if n_face else 0.0,
        "minEar": round(min((f["ear"] for f in face_frames), default=0.0), 3),
        "maxEar": round(max((f["ear"] for f in face_frames), default=0.0), 3),
        "avgMar": round(sum(f["mar"] for f in face_frames) / n_face, 3) if n_face else 0.0,
        "minMar": round(min((f["mar"] for f in face_frames), default=0.0), 3),
        "maxMar": round(max((f["mar"] for f in face_frames), default=0.0), 3),
        "perclos": perclos,
        "avgRollingPerclos": avg_rolling_perclos,
        "maxRollingPerclos": max_perclos,
        "avgPitch": round(sum(f["headPose"]["pitch"] for f in face_frames) / n_face, 1) if n_face else 0.0,
        "avgYaw": round(sum(f["headPose"]["yaw"] for f in face_frames) / n_face, 1) if n_face else 0.0,
        "avgRoll": round(sum(f["headPose"]["roll"] for f in face_frames) / n_face, 1) if n_face else 0.0,
        "headDroopEventCount": droop_ev_count,
        "totalEyeClosedDurationSec": round(closed_frames * dt_est, 2),
        "totalYawnDurationSec": round(yawn_frames * dt_est, 2),
        "eyeClosureEventCount": eye_ev_count,
        "yawnEventCount": yawn_ev_count,
        "combinedEventCount": 1 if status_dist["drowsy_both"] > 0 else 0,
        "totalDrowsyEvents": len(events),
        "blinkEstimateCount": len(normal_blinks),
        "blinksPerMinute": bpm,
        "avgBlinkDurationSec": avg_blink_dur,
        "totalAlerts": len(alerts),
        "warningAlertCount": warn_alerts,
        "drowsyAlertCount": drowsy_alerts,
        "drowsinessScore": score,
        "vigilanceStatus": final_status,
        "drowsinessLevel": final_level,
        "classificationReasons": final_reasons,
        "recommendation": rec,
        "statusDistribution": status_dist,
    }

    config_dict = {
        "earThreshold": cfg.ear_threshold,
        "marThreshold": cfg.mar_threshold,
        "perclosWarningThreshold": cfg.perclos_warning_threshold,
        "perclosDrowsyThreshold": cfg.perclos_drowsy_threshold,
        "perclosWindowSec": cfg.perclos_window_sec,
        "eyeClosedMinDurationSec": cfg.eye_closed_min_duration_sec,
        "yawnMinDurationSec": cfg.yawn_min_duration_sec,
        "headPitchThresholdDeg": cfg.head_pitch_threshold_deg,
        "headDroopMinDurationSec": cfg.head_droop_min_duration_sec,
        "smoothingAlpha": cfg.smoothing_alpha,
        "sampleFps": round(effective_fps, 1),
    }

    return {
        "summary": summary,
        "config": config_dict,
        "frames": frames,
        "blinks": blinks,
        "events": events,
        "alerts": alerts,
    }


def export_pdf_report(result: dict, pdf_path: str) -> None:
    s = result["summary"]
    styles = getSampleStyleSheet()
    doc = SimpleDocTemplate(pdf_path, pagesize=A4)
    story = [
        Paragraph(f"<b>Laporan Pemeriksaan Indikasi Kantuk EyeTech (Python CV Engine)</b>", styles["Title"]),
        Spacer(1, 8),
        Paragraph(f"Session ID: <b>{s['sessionId']}</b> | Video: {s['videoName']} | Status: <b>{s['drowsinessLevel']}</b> (Skor {s['drowsinessScore']}/100)", styles["Normal"]),
        Spacer(1, 12),
    ]
    rows = [
        ["Metrik", "Nilai"],
        ["Durasi Video", f"{s['videoDuration']} detik"],
        ["Deteksi Wajah", f"{s['faceDetectionRate']}% ({s['faceDetectedFrames']}/{s['totalFramesAnalyzed']} frame)"],
        ["Rata-rata EAR (Min/Maks)", f"{s['avgEar']} ({s['minEar']} / {s['maxEar']})"],
        ["Rata-rata MAR (Min/Maks)", f"{s['avgMar']} ({s['minMar']} / {s['maxMar']})"],
        ["PERCLOS / Maks Rolling", f"{s['perclos']}% / {s['maxRollingPerclos']}%"],
        ["Kedipan Normal & BPM", f"{s['blinkEstimateCount']}x ({s['blinksPerMinute']} BPM)"],
        ["Mata Tertutup Lama / Menguap / Menunduk", f"{s['eyeClosureEventCount']}x / {s['yawnEventCount']}x / {s['headDroopEventCount']}x"],
        ["Total Peringatan", f"{s['totalAlerts']}x ({s['warningAlertCount']} Warning, {s['drowsyAlertCount']} Drowsy)"],
        ["Rekomendasi", s["recommendation"]],
    ]
    tbl = Table(rows, colWidths=[180, 320])
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(tbl)
    doc.build(story)


def save_to_sqlite(result: dict, db_path: str) -> None:
    s = result["summary"]
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA foreign_keys = ON;")
    with conn:
        conn.execute(
            "INSERT OR IGNORE INTO profiles (profile_id, name, notes) VALUES (?, ?, '')",
            (s["profileId"], s["profileId"]),
        )
        conn.execute(
            """
            INSERT OR REPLACE INTO sessions (
              session_id, profile_id, started_at, ended_at, detection_method, video_name,
              duration_sec, total_blinks, blinks_per_minute, total_yawns,
              avg_ear, avg_mar, avg_perclos, max_perclos, total_alerts,
              vigilance_status, drowsiness_level, drowsiness_score,
              recommendation, classification_reasons_json, summary_json, config_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                s["sessionId"], s["profileId"], s["startedAt"], s["endedAt"], s["detectionMethod"], s["videoName"],
                s["videoDuration"], s["blinkEstimateCount"], s["blinksPerMinute"], s["yawnEventCount"],
                s["avgEar"], s["avgMar"], s["perclos"], s["maxRollingPerclos"], s["totalAlerts"],
                s["vigilanceStatus"], s["drowsinessLevel"], s["drowsinessScore"],
                s["recommendation"], json.dumps(s["classificationReasons"]), json.dumps(s), json.dumps(result["config"]),
            ),
        )
        frames_compact = result["frames"][:: max(1, len(result["frames"]) // 1200 or 1)]
        conn.execute(
            "INSERT OR REPLACE INTO detection_results (session_id, frames_json, blinks_json, events_json) VALUES (?, ?, ?, ?)",
            (s["sessionId"], json.dumps(frames_compact), json.dumps(result["blinks"]), json.dumps(result["events"])),
        )
        conn.execute("DELETE FROM alerts WHERE session_id = ?", (s["sessionId"],))
        for a in result["alerts"]:
            conn.execute(
                """
                INSERT OR REPLACE INTO alerts (
                  id, session_id, timestamp_sec, occurred_at, level, message, reasons_json, ear, mar, perclos, pitch
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"{s['sessionId']}-{a['id']}", s["sessionId"], a["timestampSec"], a["occurredAt"],
                    a["level"], a["message"], json.dumps(a["reasons"]), a["ear"], a["mar"], a["perclos"], a["pitch"],
                ),
            )
        conn.execute(
            """
            INSERT OR REPLACE INTO analytics (
              session_id, status_distribution_json, processing_fps, processing_time_sec, face_detection_rate
            ) VALUES (?, ?, ?, ?, ?)
            """,
            (s["sessionId"], json.dumps(s["statusDistribution"]), s["processingFps"], s["processingTimeSec"], s["faceDetectionRate"]),
        )
    conn.close()


def post_to_api(result: dict, api_url: str) -> None:
    payload = json.dumps(result).encode("utf-8")
    req = urllib.request.Request(
        api_url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        if resp.status not in (200, 201):
            raise RuntimeError(f"API mengembalikan status HTTP {resp.status}")


def load_profile_config_from_db(db_path: str, profile_id: str, cfg: EngineConfig) -> EngineConfig:
    if not db_path or not os.path.exists(db_path):
        return cfg
    conn = sqlite3.connect(db_path)
    try:
        row = conn.execute(
            "SELECT config_json FROM profile_settings WHERE profile_id = ?",
            (profile_id,),
        ).fetchone()
        if row and row[0]:
            data = json.loads(row[0])
            cfg.ear_threshold = float(data.get("earThreshold", cfg.ear_threshold))
            cfg.mar_threshold = float(data.get("marThreshold", cfg.mar_threshold))
            cfg.perclos_warning_threshold = float(data.get("perclosWarningThreshold", cfg.perclos_warning_threshold))
            cfg.perclos_drowsy_threshold = float(data.get("perclosDrowsyThreshold", cfg.perclos_drowsy_threshold))
            cfg.perclos_window_sec = float(data.get("perclosWindowSec", cfg.perclos_window_sec))
            cfg.eye_closed_min_duration_sec = float(data.get("eyeClosedMinDurationSec", cfg.eye_closed_min_duration_sec))
            cfg.yawn_min_duration_sec = float(data.get("yawnMinDurationSec", cfg.yawn_min_duration_sec))
            cfg.head_pitch_threshold_deg = float(data.get("headPitchThresholdDeg", cfg.head_pitch_threshold_deg))
            cfg.head_droop_min_duration_sec = float(data.get("headDroopMinDurationSec", cfg.head_droop_min_duration_sec))
            cfg.smoothing_alpha = float(data.get("smoothingAlpha", cfg.smoothing_alpha))
            cfg.alarm_cooldown_sec = float(data.get("alarmCooldownSec", cfg.alarm_cooldown_sec))

        cal_row = conn.execute(
            """
            SELECT is_calibrated, calibrated_ear_threshold, calibrated_mar_threshold, baseline_pitch
            FROM profile_calibrations WHERE profile_id = ?
            """,
            (profile_id,),
        ).fetchone()
        if cal_row and cal_row[0]:
            cfg.ear_threshold = float(cal_row[1] or cfg.ear_threshold)
            cfg.mar_threshold = float(cal_row[2] or cfg.mar_threshold)
            cfg.baseline_pitch = float(cal_row[3] or 0.0)
    finally:
        conn.close()
    return cfg


def save_evaluation_to_sqlite(sample: dict, db_path: str) -> None:
    conn = sqlite3.connect(db_path)
    with conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO evaluation_results (
              id, label, condition, ground_truth, predicted, fps,
              processing_time_ms, face_detection_rate, session_id, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                sample["id"], sample["label"], sample["condition"], sample["groundTruth"],
                sample["predicted"], sample["fps"], sample["processingTimeMs"],
                sample["faceDetectionRate"], sample.get("sessionId"), sample.get("notes", ""),
                sample["createdAt"],
            ),
        )
    conn.close()


def run_batch_evaluation(
    batch_dir: str,
    cfg: EngineConfig,
    model_path: Optional[str],
    profile_id: str,
    condition: str,
    save_db: str,
) -> dict:
    root = Path(batch_dir)
    if not root.exists():
        raise RuntimeError(f"Direktori batch tidak ditemukan: {batch_dir}")

    exts = {".mp4", ".avi", ".mov", ".webm", ".mkv", ".m4v"}
    samples: List[dict] = []
    for gt_label in ("normal", "drowsy"):
        sub = root / gt_label
        if not sub.exists():
            continue
        for video_file in sorted(sub.iterdir()):
            if video_file.suffix.lower() not in exts:
                continue
            res = analyze_video(str(video_file), cfg=cfg, model_path=model_path, profile_id=profile_id)
            s = res["summary"]
            predicted = "drowsy" if s["vigilanceStatus"] in ("WARNING", "DROWSINESS_DETECTED") else "normal"
            proc_ms = round(1000.0 / s["processingFps"], 1) if s["processingFps"] > 0 else 0.0
            sample = {
                "id": f"py-eval-{uuid.uuid4().hex[:8]}",
                "label": video_file.name,
                "condition": condition,
                "groundTruth": gt_label,
                "predicted": predicted,
                "fps": s["processingFps"],
                "processingTimeMs": proc_ms,
                "faceDetectionRate": s["faceDetectionRate"],
                "sessionId": s["sessionId"],
                "notes": f"Batch Python • PERCLOS {s['perclos']}% • Skor {s['drowsinessScore']}/100",
                "createdAt": datetime.now(timezone.utc).isoformat(),
            }
            samples.append(sample)
            if save_db:
                save_to_sqlite(res, save_db)
                save_evaluation_to_sqlite(sample, save_db)

    tp = sum(1 for x in samples if x["groundTruth"] == "drowsy" and x["predicted"] == "drowsy")
    fp = sum(1 for x in samples if x["groundTruth"] == "normal" and x["predicted"] == "drowsy")
    tn = sum(1 for x in samples if x["groundTruth"] == "normal" and x["predicted"] == "normal")
    fn = sum(1 for x in samples if x["groundTruth"] == "drowsy" and x["predicted"] == "normal")
    total = len(samples)
    acc = round(((tp + tn) / total) * 100.0, 2) if total else 0.0
    return {"total": total, "tp": tp, "fp": fp, "tn": tn, "fn": fn, "accuracy": acc, "samples": samples}


def main():
    parser = argparse.ArgumentParser(description="EyeTech Python OpenCV/MediaPipe/SciPy Analyzer")
    parser.add_argument("--video", default="", help="Path ke file video digital")
    parser.add_argument("--batch-dir", default="", help="Folder dataset evaluasi berisi subfolder normal/ & drowsy/")
    parser.add_argument("--condition", default="Umum", help="Label kondisi pengujian untuk mode --batch-dir")
    parser.add_argument("--out", default="eyetech_output.json", help="Path output JSON")
    parser.add_argument("--pdf", default="", help="Path opsional ekspor laporan PDF (ReportLab)")
    parser.add_argument("--save-db", default="", help="Path opsional SQLite DB (mis. server/eyetech.db)")
    parser.add_argument("--load-db-profile", action="store_true", help="Muat threshold & kalibrasi profil dari --save-db")
    parser.add_argument("--api", default="", help="URL endpoint opsional POST /api/sessions")
    parser.add_argument("--model", default="", help="Path opsional face_landmarker.task")
    parser.add_argument("--profile", default="default", help="ID profil subjek (default: default)")
    parser.add_argument("--ear-threshold", type=float, default=None, help="Override EAR threshold")
    parser.add_argument("--mar-threshold", type=float, default=None, help="Override MAR threshold")
    parser.add_argument("--perclos-warning", type=float, default=None, help="Override PERCLOS warning (%)")
    parser.add_argument("--perclos-drowsy", type=float, default=None, help="Override PERCLOS drowsy (%)")
    parser.add_argument("--sample-fps", type=float, default=0.0, help="Target sampling FPS (0 = asli)")
    args = parser.parse_args()

    if not args.video and not args.batch_dir:
        parser.error("Wajib menyertakan --video atau --batch-dir.")

    cfg = EngineConfig()
    if args.load_db_profile and args.save_db:
        cfg = load_profile_config_from_db(args.save_db, args.profile, cfg)
    if args.ear_threshold is not None:
        cfg.ear_threshold = args.ear_threshold
    if args.mar_threshold is not None:
        cfg.mar_threshold = args.mar_threshold
    if args.perclos_warning is not None:
        cfg.perclos_warning_threshold = args.perclos_warning
    if args.perclos_drowsy is not None:
        cfg.perclos_drowsy_threshold = args.perclos_drowsy
    if args.sample_fps > 0:
        cfg.sample_fps = args.sample_fps

    if args.batch_dir:
        report = run_batch_evaluation(
            args.batch_dir, cfg, args.model or None, args.profile, args.condition, args.save_db
        )
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
        print(
            f"Batch evaluasi selesai: {report['total']} video | "
            f"TP={report['tp']} FP={report['fp']} TN={report['tn']} FN={report['fn']} | "
            f"Accuracy={report['accuracy']}%"
        )
        return

    result = analyze_video(args.video, cfg=cfg, model_path=args.model or None, profile_id=args.profile)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)

    s = result["summary"]
    print(f"Analisis selesai: {s['totalFramesAnalyzed']} frame ({s['processingFps']} FPS) | Status: {s['drowsinessLevel']} (Skor {s['drowsinessScore']}/100)")
    print(f"Output JSON: {args.out}")

    if args.pdf:
        export_pdf_report(result, args.pdf)
        print(f"Laporan PDF: {args.pdf}")
    if args.save_db:
        save_to_sqlite(result, args.save_db)
        print(f"Tersimpan ke SQLite: {args.save_db} (Session {s['sessionId']})")
    if args.api:
        post_to_api(result, args.api)
        print(f"Terkirim ke API: {args.api} (Session {s['sessionId']})")


if __name__ == "__main__":
    main()
