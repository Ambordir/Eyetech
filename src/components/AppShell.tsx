import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Camera,
  Database,
  Eye,
  FileDown,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  Menu,
  Settings,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { VigilanceStatus } from '../types/analysis';

export type NavPageId =
  | 'dashboard'
  | 'upload'
  | 'camera'
  | 'analytics'
  | 'history'
  | 'reports'
  | 'evaluation'
  | 'settings'
  | 'about';

interface AppShellProps {
  activePage: NavPageId;
  onNavigate: (page: NavPageId) => void;
  apiOnline: boolean;
  dbLabel: string;
  activeProfileName?: string;
  activeSessionId?: string;
  activeStatus?: VigilanceStatus;
  alarmEnabled: boolean;
  onToggleAlarm: () => void;
  hasResult: boolean;
  isProcessing: boolean;
  onRunDemo: () => void;
  onQuickExportPdf: () => void;
  children: React.ReactNode;
}

const NAV_GROUPS: {
  groupLabel: string;
  items: {
    id: NavPageId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[];
}[] = [
  {
    groupLabel: 'MONITORING',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'upload', label: 'Upload Video', icon: Upload },
      { id: 'camera', label: 'Live Camera', icon: Camera },
    ],
  },
  {
    groupLabel: 'ANALISIS & DATA',
    items: [
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'history', label: 'History', icon: History },
      { id: 'reports', label: 'Reports', icon: FileText },
      { id: 'evaluation', label: 'Evaluation', icon: FlaskConical },
    ],
  },
  {
    groupLabel: 'SISTEM',
    items: [
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'about', label: 'About', icon: BookOpen },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export const AppShell: React.FC<AppShellProps> = ({
  activePage,
  onNavigate,
  apiOnline,
  dbLabel,
  activeProfileName,
  activeSessionId,
  activeStatus,
  alarmEnabled,
  onToggleAlarm,
  hasResult,
  isProcessing,
  onRunDemo,
  onQuickExportPdf,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const statusBadgeStyle =
    activeStatus === 'DROWSINESS_DETECTED'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/40 shadow-[0_0_14px_rgba(244,63,94,0.2)]'
      : activeStatus === 'WARNING'
        ? 'bg-amber-500/15 text-amber-200 border-amber-400/40 shadow-[0_0_14px_rgba(245,158,11,0.18)]'
        : activeStatus === 'NO_FACE'
          ? 'bg-slate-800/80 text-slate-300 border-slate-600/60'
          : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35 shadow-[0_0_14px_rgba(16,185,129,0.16)]';

  const currentNavLabel =
    ALL_NAV_ITEMS.find((n) => n.id === activePage)?.label ?? 'Dashboard';

  const renderNavList = (closeDrawer = false) => (
    <div className="space-y-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.groupLabel} className="space-y-1.5">
          <div className="px-3 text-[10px] font-bold tracking-[0.14em] text-slate-500 uppercase">
            {group.groupLabel}
          </div>
          <div className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigate(item.id);
                    if (closeDrawer) setMobileMenuOpen(false);
                  }}
                  className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer group ${
                    active
                      ? 'bg-gradient-to-r from-cyan-500/18 via-blue-500/12 to-indigo-500/5 text-white border border-cyan-400/30 shadow-[0_6px_20px_-8px_rgba(34,211,238,0.45)]'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 rounded-r-full bg-gradient-to-b from-cyan-300 to-indigo-400 shadow-[0_0_10px_#22d3ee]" />
                  )}
                  <Icon
                    className={`w-4 h-4 transition-colors ${
                      active
                        ? 'text-cyan-300'
                        : 'text-slate-500 group-hover:text-cyan-400/80'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen flex text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-white/[0.07] bg-[#050916]/85 backdrop-blur-2xl sticky top-0 h-screen">
        {/* Brand */}
        <div className="h-[68px] px-5 border-b border-white/[0.07] flex items-center gap-3">
          <div className="relative w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400/25 via-blue-500/20 to-indigo-500/30 border border-cyan-400/40 flex items-center justify-center shadow-[0_0_24px_-4px_rgba(34,211,238,0.45)]">
            <Eye className="w-5 h-5 text-cyan-300" />
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#050916] shadow-[0_0_8px_#34d399]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 font-display text-lg font-extrabold tracking-tight text-white leading-none">
              <span>
                Eye<span className="bg-gradient-to-r from-cyan-300 to-indigo-400 bg-clip-text text-transparent">Tech</span>
              </span>
              <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                2.0
              </span>
            </div>
            <p className="text-[10px] text-slate-400 mt-1 tracking-wide">
              Biometric Vision Suite
            </p>
          </div>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-3 py-5">{renderNavList(false)}</nav>

        {/* Database Status Footer */}
        <div className="p-3.5 border-t border-white/[0.07]">
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 text-slate-200 font-semibold">
                <Database className="w-3.5 h-3.5 text-cyan-400" />
                Database Engine
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                  apiOnline ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    apiOnline
                      ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                      : 'bg-amber-400'
                  }`}
                />
                {apiOnline ? 'Live' : 'Local'}
              </span>
            </div>
            <p className="text-[10px] font-mono text-slate-400 truncate">
              {apiOnline ? dbLabel : 'Local Fallback Active'}
            </p>
            {activeProfileName && (
              <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between text-[10px]">
                <span className="text-slate-500">Profil Aktif</span>
                <span className="text-cyan-300 font-semibold truncate max-w-[110px]">
                  {activeProfileName}
                </span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#02050e]/80 backdrop-blur-md"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[82vw] bg-[#060b18] border-r border-white/[0.08] flex flex-col h-full z-10">
            <div className="h-16 px-4 border-b border-white/[0.07] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center">
                  <Eye className="w-4 h-4 text-cyan-300" />
                </div>
                <span className="font-display font-extrabold text-white">
                  Eye<span className="text-cyan-300">Tech</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3.5">{renderNavList(true)}</nav>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-30 h-[68px] border-b border-white/[0.07] bg-[#060b18]/75 backdrop-blur-2xl px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-white/[0.05] border border-white/[0.09] text-slate-200"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-white truncate">
                {currentNavLabel}
              </h1>
              {activeSessionId && (
                <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono bg-white/[0.04] text-cyan-200 border border-white/[0.09]">
                  <Activity className="w-3 h-3 text-cyan-400" />
                  {activeSessionId}
                </span>
              )}
              {activeStatus && (
                <span
                  className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide border ${statusBadgeStyle}`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-current" />
                  {activeStatus.replace('_', ' ')}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Global Alarm Toggle */}
            <button
              type="button"
              onClick={onToggleAlarm}
              title={alarmEnabled ? 'Alarm Suara Aktif' : 'Alarm Suara Nonaktif'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                alarmEnabled
                  ? 'bg-emerald-500/12 text-emerald-300 border-emerald-400/30 hover:bg-emerald-500/20'
                  : 'bg-white/[0.04] text-slate-400 border-white/[0.08] hover:text-slate-200'
              }`}
            >
              {alarmEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {alarmEnabled ? 'Alarm ON' : 'Alarm OFF'}
              </span>
            </button>

            <button
              type="button"
              disabled={isProcessing}
              onClick={onRunDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border border-indigo-400/30 transition-all cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
              <span className="hidden sm:inline">Demo Simulasi</span>
            </button>

            {hasResult && (
              <button
                type="button"
                onClick={onQuickExportPdf}
                className="btn-primary-glow inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Ekspor PDF</span>
              </button>
            )}
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-7 space-y-6">
          {children}
        </main>

        {/* Footer */}
        <footer className="border-t border-white/[0.06] bg-[#050814]/70 px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
          <p>
            <strong className="text-slate-300">EyeTech v2.0</strong> — Sistem Deteksi
            Indikasi Kantuk Berbasis Computer Vision (MediaPipe Face Mesh, EAR, MAR,
            PERCLOS, Head Pose).
          </p>
          <p className="font-mono text-slate-500">
            Privasi Lokal • Pemrosesan CV On-Device
          </p>
        </footer>
      </div>
    </div>
  );
};
