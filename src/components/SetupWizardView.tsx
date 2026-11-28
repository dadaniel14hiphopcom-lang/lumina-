import {
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
  Upload,
  User,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { useSocial } from '../context/SocialContext';
import { ADMIN_EMAIL } from '../lib/firebase';

async function compressAvatarFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Imagem inválida.'));
    el.src = dataUrl;
  });

  const maxSide = 320;
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.86);
}

function generateStrongAdminPassword(): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
  const length = 14;
  const buf = new Uint32Array(length);
  window.crypto.getRandomValues(buf);
  const chars: string[] = [];
  for (let i = 0; i < length; i++) {
    chars.push(charset[buf[i] % charset.length]);
  }
  return `Adm-${chars.join('')}`;
}

export function SetupWizardView() {
  const {
    theme,
    toggleTheme,
    setupState,
    completeInitialSetup,
    refreshSetupStatus,
    showToast,
  } = useSocial();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState(ADMIN_EMAIL);
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string>('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [realUsersOnly, setRealUsersOnly] = useState(true);
  const [openAdminAfter, setOpenAdminAfter] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanHandlePreview = useMemo(
    () =>
      username
        .trim()
        .toLowerCase()
        .replace(/^@/, '')
        .replace(/[^a-z0-9._]/g, '')
        .slice(0, 32),
    [username]
  );

  const passwordScore = useMemo(() => {
    if (!password) return 0;
    let score = 0;
    if (password.length >= 6) score += 1;
    if (password.length >= 10) score += 1;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
    if (/[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
    return score;
  }, [password]);

  const strengthLabel =
    passwordScore <= 1
      ? 'Mínima'
      : passwordScore === 2
      ? 'Razoável'
      : passwordScore === 3
      ? 'Forte'
      : 'Excelente';

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Selecione um arquivo de imagem válido (PNG, JPG ou WebP).');
      return;
    }
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarUrl(compressed);
      setError(null);
    } catch {
      setError('Não foi possível processar a imagem selecionada.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = displayName.trim();
    if (cleanName.length < 2) {
      setError('Informe o nome de exibição do primeiro Administrador (mínimo 2 caracteres).');
      return;
    }
    if (cleanHandlePreview.length < 3) {
      setError('Informe um @usuário válido com pelo menos 3 caracteres.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Informe um e-mail válido para o Administrador.');
      return;
    }
    if (password.trim().length < 6) {
      setError('Crie uma senha de Administrador com pelo menos 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('A confirmação da senha não confere.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await completeInitialSetup({
        displayName: cleanName,
        username: cleanHandlePreview,
        email: cleanEmail,
        password: password.trim(),
        bio: bio.trim(),
        avatarUrl: avatarUrl || undefined,
        realUsersOnly,
        openAdminAfter,
      });
      if (!res.ok) {
        setError(res.error || 'Não foi possível concluir a configuração inicial.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecheck = async () => {
    setRefreshing(true);
    try {
      await refreshSetupStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-between bg-zinc-50 px-4 py-6 text-zinc-950 dark:bg-[#050505] dark:text-zinc-100">
      {/* Top Bar */}
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 text-white">
            <Camera className="h-5 w-5" />
          </span>
          <div>
            <span className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Lumina
            </span>
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Modo de Configuração Inicial
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRecheck}
            disabled={refreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Verificar status</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Setup Card */}
      <main className="mx-auto my-8 w-full max-w-4xl">
        <div className="grid gap-8 lg:grid-cols-[1fr_1.35fr] lg:items-start">
          {/* Left Context & Live Admin Card Preview */}
          <div className="space-y-6">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                <Shield className="h-3.5 w-3.5" />
                <span>Primeira implantação</span>
              </div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-zinc-950 dark:text-white sm:text-4xl">
                Configure o primeiro Administrador da Lumina
              </h1>
              <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                Esta página inicial aparece automaticamente quando a rede é hospedada pela primeira vez. Crie o perfil e a senha do Administrador principal para assumir o controle do site.
              </p>
            </div>

            {/* Live Preview of Admin Profile */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Prévia do perfil Administrador
              </p>
              <div className="mt-4 flex items-center gap-3.5">
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName || 'Administrador'}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-400">
                      <User className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-zinc-950 dark:text-white">
                      {displayName.trim() || 'Administrador Lumina'}
                    </span>
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-500 text-white">
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                  </div>
                  <p className="truncate font-mono text-xs text-zinc-500 dark:text-zinc-400">
                    @{cleanHandlePreview || 'admin.lumina'}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {email.trim().toLowerCase() || ADMIN_EMAIL}
                  </p>
                </div>
              </div>
              {bio.trim() && (
                <p className="mt-3 border-t border-zinc-100 pt-3 text-xs text-zinc-600 dark:border-zinc-900 dark:text-zinc-300">
                  {bio.trim()}
                </p>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-zinc-100 pt-3 text-[11px] text-zinc-500 dark:border-zinc-900 dark:text-zinc-400">
                <div>
                  <span className="block font-semibold text-zinc-800 dark:text-zinc-200">
                    Ambiente
                  </span>
                  <span>
                    {setupState.serverAvailable ? 'Servidor Node.js + API' : 'Hospedagem estática'}
                  </span>
                </div>
                <div>
                  <span className="block font-semibold text-zinc-800 dark:text-zinc-200">
                    Bloqueio único
                  </span>
                  <span>Travado após concluir</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Form */}
          <form
            onSubmit={handleSubmit}
            className="space-y-6 rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950"
          >
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/30 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            {/* Step 01: Admin Profile */}
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5 dark:border-zinc-900">
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  01 · Primeiro Perfil Administrador
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    if (!displayName.trim()) setDisplayName('Daniel (Admin)');
                    if (!username.trim()) setUsername('dadaniel14hiphop');
                    setEmail(ADMIN_EMAIL);
                  }}
                  className="text-[11px] font-semibold text-sky-600 hover:underline dark:text-sky-400"
                >
                  Preencher perfil padrão
                </button>
              </div>

              <div className="flex items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{avatarUrl ? 'Trocar foto de perfil' : 'Escolher foto de perfil'}</span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                  >
                    Remover foto
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Nome de exibição *
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex: Daniel Silva"
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Nome de usuário (@) *
                  </span>
                  <div className="flex h-10 items-center rounded-xl border border-zinc-200 bg-zinc-50 px-3 focus-within:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
                    <span className="text-sm text-zinc-400">@</span>
                    <input
                      type="text"
                      required
                      maxLength={32}
                      value={username}
                      onChange={(e) =>
                        setUsername(
                          e.target.value
                            .toLowerCase()
                            .replace(/^@/, '')
                            .replace(/[^a-z0-9._]/g, '')
                        )
                      }
                      placeholder="admin.lumina"
                      className="h-full w-full bg-transparent pl-1 font-mono text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none dark:text-white"
                    />
                  </div>
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  E-mail do Administrador *
                </span>
                <div className="flex h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 focus-within:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
                  <Mail className="h-4 w-4 shrink-0 text-zinc-400" />
                  <input
                    type="email"
                    required
                    maxLength={140}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@seudominio.com"
                    className="h-full w-full bg-transparent text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none dark:text-white"
                  />
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Padrão vinculado ao Firestore: <span className="font-mono">{ADMIN_EMAIL}</span> (editável para hospedagens independentes).
                </p>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Bio do Administrador (opcional)
                </span>
                <input
                  type="text"
                  maxLength={160}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Administrador principal da rede Lumina."
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                />
              </label>
            </section>

            {/* Step 02: Admin Password */}
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5 dark:border-zinc-900">
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  02 · Senha do Administrador
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    const generated = generateStrongAdminPassword();
                    setPassword(generated);
                    setConfirmPassword(generated);
                    setShowPassword(true);
                    showToast('Senha forte gerada! Guarde em local seguro.');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Gerar senha forte</span>
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Criar senha de Administrador *
                  </span>
                  <div className="flex h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 focus-within:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
                    <KeyRound className="h-4 w-4 shrink-0 text-zinc-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="h-full w-full bg-transparent font-mono text-sm text-zinc-950 placeholder:font-sans placeholder:text-zinc-400 focus:outline-none dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    {password && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(password);
                          showToast('Senha copiada para a área de transferência');
                        }}
                        aria-label="Copiar senha"
                        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Confirmar senha *
                  </span>
                  <div className="flex h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 focus-within:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
                    <Lock className="h-4 w-4 shrink-0 text-zinc-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={128}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a senha"
                      className="h-full w-full bg-transparent font-mono text-sm text-zinc-950 placeholder:font-sans placeholder:text-zinc-400 focus:outline-none dark:text-white"
                    />
                  </div>
                </label>
              </div>

              {password.length > 0 && (
                <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-900">
                    <div
                      className={`h-full transition-all ${
                        passwordScore <= 1
                          ? 'w-1/4 bg-rose-500'
                          : passwordScore === 2
                          ? 'w-2/4 bg-amber-500'
                          : passwordScore === 3
                          ? 'w-3/4 bg-sky-500'
                          : 'w-full bg-emerald-500'
                      }`}
                    />
                  </div>
                  <span className="tabular-nums font-medium">Força: {strengthLabel}</span>
                </div>
              )}
            </section>

            {/* Step 03: Site preferences */}
            <section className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/40">
              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={realUsersOnly}
                  onChange={(e) => setRealUsersOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-300 text-zinc-950 focus:ring-0 dark:border-zinc-700"
                />
                <span>Ocultar perfis de demonstração e exibir apenas usuários reais</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={openAdminAfter}
                  onChange={(e) => setOpenAdminAfter(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-300 text-zinc-950 focus:ring-0 dark:border-zinc-700"
                />
                <span>Abrir o Painel Administrativo logo após concluir a configuração</span>
              </label>
            </section>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
            >
              <Shield className="h-4 w-4" />
              <span>
                {submitting
                  ? 'Configurando Administrador...'
                  : 'Concluir configuração e entrar como Administrador'}
              </span>
            </button>
          </form>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-4xl text-center text-xs text-zinc-400 dark:text-zinc-600">
        Após a conclusão, a página de configuração inicial é bloqueada automaticamente e os visitantes verão a tela normal de login da Lumina.
      </footer>
    </div>
  );
}
