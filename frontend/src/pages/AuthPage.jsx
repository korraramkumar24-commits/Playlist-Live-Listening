import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { AlertTriangle, ArrowLeft, Headphones, LockKeyhole, Mail, UserRound } from 'lucide-react';
import { authApi } from '../api/authApi';
import { getErrorMessage } from '../api/client';
import { useAuthStore } from '../store/authStore';
import Button from '../components/ui/Button';
import Field from '../components/ui/Field';
import toast from 'react-hot-toast';

const strongPassword = z
  .string()
  .min(8, 'Use at least 8 characters')
  .regex(/[a-z]/, 'Add a lowercase letter')
  .regex(/[A-Z]/, 'Add an uppercase letter')
  .regex(/[0-9]/, 'Add a number')
  .regex(/[^A-Za-z0-9]/, 'Add a symbol');

const schemas = {
  login: z.object({
    email: z.string().min(1, 'Email or username is required'),
    password: z.string().min(1, 'Password is required'),
  }),
  register: z.object({
    name: z.string().min(2, 'Name must be at least 2 characters'),
    username: z
      .string()
      .min(3, 'Username must be at least 3 characters')
      .regex(/^[a-zA-Z0-9_]+$/, 'Use letters, numbers, and underscores'),
    email: z.string().email('Enter a valid email address'),
    password: strongPassword,
  }),
  forgot: z.object({ email: z.string().email('Enter a valid email address') }),
  reset: z
    .object({
      password: strongPassword,
      confirmPassword: z.string(),
    })
    .refine((values) => values.password === values.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    }),
};

export default function AuthPage({ mode }) {
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const setSession = useAuthStore((state) => state.setSession);
  const resetToken = params.get('token') || location.pathname.split('/').pop();
  const schema = schemas[mode] || schemas.login;
  const {
    register,
    handleSubmit,
    formState: { errors },
    control,
  } = useForm({ resolver: zodResolver(schema) });
  const passwordValue = useWatch({ control, name: 'password', defaultValue: '' });
  const isRegister = mode === 'register';
  const showsPasswordStrength = isRegister || mode === 'reset';
  const passwordChecks = [
    passwordValue.length >= 8,
    /[a-z]/.test(passwordValue),
    /[A-Z]/.test(passwordValue),
    /[0-9]/.test(passwordValue),
    /[^A-Za-z0-9]/.test(passwordValue),
  ];
  const passwordStrength = passwordChecks.filter(Boolean).length;
  const strengthLabel = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Strong'][passwordStrength];

  const submit = async (values) => {
    setBusy(true);
    setSubmitError('');
    try {
      if (mode === 'forgot') {
        await authApi.forgotPassword(values.email);
        toast.success('If your account exists, a reset link has been sent.');
      } else if (mode === 'reset') {
        await authApi.resetPassword(resetToken, values.password);
        toast.success('Password updated. Sign in with your new password.');
        navigate('/auth/login');
      } else {
        const result = await authApi[mode](values);
        if (!result?.accessToken || !result?.refreshToken || !result?.user) {
          throw new Error('The authentication response was incomplete. Please try again.');
        }
        setSession(result);
        toast.success(isRegister ? 'Welcome to the room' : 'Welcome back');
        const destination = location.state?.from;
        const target =
          typeof destination === 'string'
            ? destination
            : destination
              ? `${destination.pathname || '/discover'}${destination.search || ''}${destination.hash || ''}`
              : '/discover';
        navigate(target, { replace: true });
      }
    } catch (error) {
      const message = getErrorMessage(error);
      setSubmitError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === 'register'
      ? 'Make room for music.'
      : mode === 'forgot'
        ? 'Reset your password.'
        : mode === 'reset'
          ? 'Set a new password.'
          : 'Your people are playing.';
  const subtitle =
    mode === 'register'
      ? 'Create your account and find your next listening crew.'
      : mode === 'forgot'
        ? 'We’ll send you a secure link if the email is registered.'
        : mode === 'reset'
          ? 'Choose a new password for your account.'
          : 'Sign in to get back to the songs you share.';

  return (
    <main className="grid min-h-screen bg-ink text-white lg:grid-cols-[1.05fr_.95fr]">
      <section className="relative hidden overflow-hidden border-r border-white/[.06] p-12 lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div className="absolute -left-40 top-1/3 h-[32rem] w-[32rem] rounded-full bg-accent/[.07] blur-[100px]" />
        <Link to="/auth/login" className="relative flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-accent text-ink">
            <Headphones size={23} />
          </div>
          <span className="font-display text-xl font-extrabold">sidestage</span>
        </Link>
        <div className="relative max-w-xl">
          <p className="mb-4 text-xs font-bold uppercase tracking-[.24em] text-accent">
            A better kind of listening party
          </p>
          <h1 className="font-display text-6xl font-extrabold leading-[1.05] tracking-tight xl:text-7xl">
            Find your people.
            <br />
            <span className="text-accent">Press play</span>
            <br />
            together.
          </h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-white/50">
            Shared queues, live rooms, and the little moments that make a song yours.
          </p>
        </div>
        <div className="relative flex items-center gap-3 text-sm text-white/40">
          <div className="flex -space-x-2">
            {['M', 'A', 'J', 'S'].map((letter, index) => (
              <div
                key={letter}
                className={`grid h-8 w-8 place-items-center rounded-full border-2 border-ink text-[10px] font-bold text-ink ${['bg-violet', 'bg-accent', 'bg-[#ffb98b]', 'bg-[#86d8ff]'][index]}`}
              >
                {letter}
              </div>
            ))}
          </div>
          <span>Good music gets better together.</span>
        </div>
      </section>
      <section className="flex min-h-screen flex-col justify-center px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-md">
          <Link
            to="/discover"
            className="mb-12 inline-flex items-center gap-2 text-sm text-white/40 transition hover:text-white lg:hidden"
          >
            <ArrowLeft size={16} /> Back to home
          </Link>
          <div className="mb-8 lg:hidden">
            <div className="mb-5 grid h-11 w-11 place-items-center rounded-2xl bg-accent text-ink">
              <Headphones size={23} />
            </div>
            <p className="font-display text-xl font-extrabold">sidestage</p>
          </div>
          <p className="mb-3 text-xs font-bold uppercase tracking-[.2em] text-accent">
            {mode === 'register'
              ? 'Join the listening party'
              : mode === 'login'
                ? 'Welcome back'
                : 'Account recovery'}
          </p>
          <h2 className="font-display text-4xl font-extrabold tracking-tight">{title}</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">{subtitle}</p>
          {submitError && (
            <div
              role="alert"
              aria-live="assertive"
              className={`mt-5 flex items-start gap-2 rounded-xl border p-3 text-sm ${
                /suspend|ban|permanent/i.test(submitError)
                  ? 'border-rose-300/20 bg-rose-400/10 text-rose-200'
                  : 'border-amber-300/20 bg-amber-400/10 text-amber-100'
              }`}
            >
              <AlertTriangle size={17} className="mt-0.5 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}
          <form className="mt-8 space-y-4" onSubmit={handleSubmit(submit)} noValidate>
            {isRegister && (
              <Field
                label="Your name"
                placeholder="Alex Morgan"
                icon={UserRound}
                error={errors.name?.message}
                {...register('name')}
              />
            )}
            {isRegister && (
              <Field
                label="Username"
                placeholder="alexmorgan"
                icon={UserRound}
                error={errors.username?.message}
                {...register('username')}
              />
            )}
            {mode !== 'reset' && (
              <Field
                label={isRegister ? 'Email address' : 'Email or username'}
                type={mode === 'login' ? 'text' : 'email'}
                placeholder={mode === 'login' ? 'you@example.com' : 'you@example.com'}
                icon={Mail}
                error={errors.email?.message}
                {...register('email')}
              />
            )}
            {mode !== 'forgot' && (
              <Field
                label={mode === 'reset' ? 'New password' : 'Password'}
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="••••••••••"
                icon={LockKeyhole}
                error={errors.password?.message}
                {...register('password')}
              />
            )}
            {showsPasswordStrength && (
              <div aria-live="polite" className="-mt-1 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/40">Password strength</span>
                  <span
                    className={
                      passwordStrength >= 4 ? 'font-semibold text-emerald-300' : 'text-white/45'
                    }
                  >
                    {passwordValue ? strengthLabel : 'Enter a password'}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1" aria-hidden="true">
                  {passwordChecks.map((passed, index) => (
                    <span
                      key={index}
                      className={`h-1 rounded-full ${
                        index < passwordStrength
                          ? passwordStrength >= 4
                            ? 'bg-emerald-300'
                            : passwordStrength >= 2
                              ? 'bg-amber-300'
                              : 'bg-rose-300'
                          : 'bg-white/10'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}
            {mode === 'reset' && (
              <Field
                label="Confirm new password"
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                icon={LockKeyhole}
                error={errors.confirmPassword?.message}
                {...register('confirmPassword')}
              />
            )}
            {mode === 'login' && (
              <div className="flex justify-end">
                <Link
                  className="text-xs font-semibold text-accent hover:text-white"
                  to="/auth/forgot-password"
                >
                  Forgot password?
                </Link>
              </div>
            )}
            <Button loading={busy} className="mt-3 w-full py-3">
              {mode === 'register'
                ? 'Create account'
                : mode === 'login'
                  ? 'Sign in'
                  : mode === 'forgot'
                    ? 'Send reset link'
                    : 'Update password'}
            </Button>
          </form>
          <p className="mt-7 text-center text-sm text-white/40">
            {mode === 'login' ? (
              <>
                New around here?{' '}
                <Link className="font-semibold text-accent hover:text-white" to="/auth/register">
                  Create an account
                </Link>
              </>
            ) : mode === 'register' ? (
              <>
                Already have an account?{' '}
                <Link className="font-semibold text-accent hover:text-white" to="/auth/login">
                  Sign in
                </Link>
              </>
            ) : (
              <Link className="font-semibold text-accent hover:text-white" to="/auth/login">
                Back to sign in
              </Link>
            )}
          </p>
          <p className="mt-12 text-center text-xs text-white/20">
            By continuing, you agree to keep the good vibes going.
          </p>
        </div>
      </section>
    </main>
  );
}
