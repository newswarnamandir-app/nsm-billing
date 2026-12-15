import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, RefreshCw, ShieldCheck, User } from 'lucide-react';
import { AppUser, SessionUser, ShopSettings } from '../types';
import { hashPassword, verifyPassword } from '../utils/passwordHash';

interface LoginScreenProps {
  settings: ShopSettings;
  users: AppUser[];
  onLoginSuccess: (session: SessionUser) => void;
  onMigrateUserPassword?: (userId: string, hashedPassword: string) => Promise<void>;
  onSyncUsersFromSheet?: () => Promise<void>;
  syncingUsers?: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  settings,
  users,
  onLoginSuccess,
  onMigrateUserPassword,
  onSyncUsersFromSheet,
  syncingUsers = false,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasFactoryDefaultAdmin, setHasFactoryDefaultAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    const defaultAdmin = users.find(
      (u) => u.role === 'ADMIN' && u.username.trim().toLowerCase() === 'admin'
    );
    if (!defaultAdmin) {
      setHasFactoryDefaultAdmin(false);
      return;
    }
    void verifyPassword('Admin', defaultAdmin.password).then(({ valid }) => {
      if (active) setHasFactoryDefaultAdmin(valid);
    });
    return () => {
      active = false;
    };
  }, [users]);

  const matchedPreviewUser = username.trim()
    ? users.find((u) => u.username.trim().toLowerCase() === username.trim().toLowerCase())
    : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      setErrorMsg('Please enter both Username and Password.');
      return;
    }

    const candidate = users.find((u) => u.username.trim().toLowerCase() === cleanUser);
    if (!candidate) {
      setErrorMsg('Invalid username or password. Please check and try again.');
      return;
    }

    const { valid, needsMigration } = await verifyPassword(password, candidate.password);
    if (!valid) {
      setErrorMsg('Invalid username or password. Please check and try again.');
      return;
    }

    if (needsMigration && onMigrateUserPassword) {
      const hashed = await hashPassword(password);
      void onMigrateUserPassword(candidate.id, hashed);
    }

    setErrorMsg(null);
    const tabs = candidate.allowedTabs || candidate.AllowedTabs;
    onLoginSuccess({
      id: candidate.id,
      username: candidate.username,
      fullName: candidate.fullName,
      role: candidate.role,
      allowedTabs: tabs,
      AllowedTabs: tabs,
    });
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#FAF7F2] px-6 py-12 sm:px-8">
      {/* Architectural Deep Royal Midnight Backdrop Anchor */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-60 border-b border-[#D4AF37]/55 bg-[#0B132B]" />

      {/* Centered Architectural Showroom Card */}
      <div className="relative z-10 w-full max-w-[440px] overflow-hidden rounded-2xl border border-[#D6C7B2] bg-white shadow-[0_28px_70px_-18px_rgba(11,19,43,0.22)]">
        {/* Subtle Satin 22K Gold Filigree Top Border */}
        <div
          className="h-1.5 w-full"
          style={{
            background:
              'linear-gradient(90deg, #8C6209 0%, #D4AF37 35%, #F5E6C4 50%, #D4AF37 65%, #8C6209 100%)',
          }}
        />

        {/* Royal Heritage Showroom Masthead */}
        <div className="border-b border-[#E8DFD1] bg-[#0B132B] px-7 py-8 text-center text-white">
          <div
            className="mb-3 text-xs font-semibold tracking-[0.14em] text-[#D4AF37]"
            style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
          >
            লক্ষ্মী ঝাঁপি | Lokkhi Jhapi
          </div>

          <div className="mx-auto mb-4 flex h-[68px] w-[68px] items-center justify-center overflow-hidden rounded-full border border-[#D4AF37]/70 bg-[#121D3D] shadow-inner">
            {settings.shopLogoBase64 ? (
              <img
                src={settings.shopLogoBase64}
                alt={settings.shopName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain p-2"
              />
            ) : (
              <span className="font-display text-3xl font-bold text-[#D4AF37]">
                {(settings.shopName || 'S').charAt(0).toUpperCase()}
              </span>
            )}
          </div>

          {settings.shopNameBn && (
            <div
              className="mb-1 text-base font-bold text-[#D4AF37]"
              style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
            >
              {settings.shopNameBn}
            </div>
          )}

          <h1 className="font-display text-3xl font-bold tracking-wide text-[#F5E6C4] sm:text-4xl">
            {settings.shopName}
          </h1>

          {/* Gold Filigree Ornament */}
          <div className="mx-auto my-3 flex items-center justify-center gap-2.5 text-[#D4AF37]">
            <span className="h-px w-12 bg-gradient-to-r from-transparent to-[#D4AF37]/80" />
            <span className="text-[10px] leading-none">◆</span>
            <span className="h-px w-12 bg-gradient-to-l from-transparent to-[#D4AF37]/80" />
          </div>

          <p className="text-xs font-medium tracking-wide text-slate-300">{settings.tagline}</p>
        </div>

        {/* Sign-In Form Body */}
        <form onSubmit={handleSubmit} className="space-y-5 p-7 sm:p-8">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#0B132B]">Showroom Login</h2>
              <p className="mt-0.5 text-xs font-medium text-[#6E6354]">
                {matchedPreviewUser
                  ? `Role: ${matchedPreviewUser.role === 'ADMIN' ? 'Showroom Admin' : 'Counter Salesperson'} · ${matchedPreviewUser.fullName}`
                  : 'Role Access: Admin · Counter Salesperson'}
              </p>
            </div>
            {settings.gasWebAppUrl && onSyncUsersFromSheet && (
              <button
                type="button"
                onClick={onSyncUsersFromSheet}
                disabled={syncingUsers}
                className="btn-secondary inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[#B8860B] ${syncingUsers ? 'animate-spin' : ''}`}
                />
                {syncingUsers ? 'Syncing...' : 'Sync Users'}
              </button>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#0B132B]/85">
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#B8860B]" />
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="Enter username (e.g. Admin)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-12 w-full rounded-[10px] border border-[#D6C7B2] bg-[#FAF7F2]/50 pl-10 pr-3.5 text-sm font-medium text-[#0B132B] placeholder:text-[#9B8E7E] transition-all focus:border-[#B8860B] focus:bg-white focus:ring-3 focus:ring-[#D4AF37]/25 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#0B132B]/85">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#B8860B]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-12 w-full rounded-[10px] border border-[#D6C7B2] bg-[#FAF7F2]/50 pl-10 pr-11 text-sm font-medium text-[#0B132B] placeholder:text-[#9B8E7E] transition-all focus:border-[#B8860B] focus:bg-white focus:ring-3 focus:ring-[#D4AF37]/25 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6354] hover:bg-[#FAF7F2] hover:text-[#0B132B]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#B91C1C]">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            className="btn-gold flex h-12 w-full items-center justify-center gap-2 px-5 text-sm font-bold tracking-wide"
          >
            <ShieldCheck className="h-4 w-4" />
            Login to Showroom
          </button>

          {hasFactoryDefaultAdmin && (
            <div className="border-t border-[#E8DFD1] pt-3.5 text-center text-xs text-[#6E6354]">
              Default Admin Credentials:{' '}
              <strong className="font-mono text-[#0B132B]">Admin</strong> /{' '}
              <strong className="font-mono text-[#0B132B]">Admin</strong>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
