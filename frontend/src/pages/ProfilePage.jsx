import { useEffect, useState } from 'react';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useMutation } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { authApi } from '../api/authApi';
import { getErrorMessage } from '../api/client';
import PageHeader from '../components/layout/PageHeader';
import Avatar from '../components/ui/Avatar';
import Button from '../components/ui/Button';
import Field from '../components/ui/Field';
import ConnectedAccounts from '../components/music/ConnectedAccounts';

const schema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(60),
  avatar: z
    .string()
    .url('Enter a valid image URL')
    .refine((value) => /^https?:\/\//i.test(value), 'Avatar URL must use HTTP or HTTPS')
    .or(z.literal(''))
    .optional(),
  bio: z.string().max(300, 'Bio must be 300 characters or fewer').optional(),
  favoriteGenres: z.string().optional(),
});
const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z.string().min(8, 'Use at least 8 characters'),
    confirmPassword: z.string(),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export default function ProfilePage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const clearSession = useAuthStore((state) => state.clearSession);
  const [avatarPreview, setAvatarPreview] = useState('');
  useEffect(
    () => () => {
      if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
    },
    [avatarPreview]
  );
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: user?.name || '',
      avatar: user?.avatar || '',
      bio: user?.bio || '',
      favoriteGenres: user?.preferences?.favoriteGenres?.join(', ') || '',
    },
  });
  const passwordForm = useForm({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const update = useMutation({
    mutationFn: ({ favoriteGenres, ...values }) =>
      authApi.updateProfile({
        ...values,
        preferences: {
          ...user?.preferences,
          favoriteGenres: favoriteGenres
            .split(',')
            .map((genre) => genre.trim())
            .filter(Boolean),
        },
      }),
    onSuccess: (result) => {
      const nextUser = result?.user || result;
      setUser(nextUser);
      toast.success('Profile updated');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const updatePassword = useMutation({
    mutationFn: ({ currentPassword, newPassword }) =>
      authApi.updatePassword({ currentPassword, newPassword }),
    onSuccess: () => {
      passwordForm.reset();
      clearSession();
      toast.success('Password updated. Sign in again with your new password.');
      navigate('/auth/login', { replace: true });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  return (
    <>
      <PageHeader
        eyebrow="Your account"
        title="A little about you."
        description="Make your profile feel like yours. Pick a name, a photo, and the sounds you love."
      />
      <div className="grid gap-6 xl:grid-cols-[.7fr_1.3fr]">
        <section className="rounded-2xl border border-white/[.07] bg-panel p-6">
          <div className="flex items-center gap-4">
            <Avatar
              src={avatarPreview || form.watch('avatar')}
              name={form.watch('name')}
              size="lg"
            />
            <div>
              <p className="font-display text-xl font-bold">{form.watch('name') || 'Listener'}</p>
              <p className="text-sm text-white/40">@{user?.username}</p>
            </div>
          </div>
          <div className="mt-6 rounded-xl bg-white/[.03] p-4">
            <p className="text-xs uppercase tracking-wider text-white/35">Favorite genres</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(user?.preferences?.favoriteGenres || []).length ? (
                user.preferences.favoriteGenres.map((genre) => (
                  <span
                    key={genre}
                    className="rounded-full bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent"
                  >
                    {genre}
                  </span>
                ))
              ) : (
                <span className="text-sm text-white/40">Add your favorites below</span>
              )}
            </div>
          </div>
        </section>
        <section className="rounded-2xl border border-white/[.07] bg-panel p-6">
          <h2 className="mb-5 font-display text-xl font-bold">Edit profile</h2>
          <form
            className="space-y-4"
            onSubmit={form.handleSubmit((values) => update.mutate(values))}
          >
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex min-h-10 cursor-pointer items-center rounded-xl border border-white/10 px-4 text-sm font-semibold text-white/75 transition hover:bg-white/[.05] focus-within:ring-2 focus-within:ring-pink">
                Preview an image
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  aria-label="Choose avatar image to preview"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    if (!file.type.startsWith('image/')) {
                      toast.error('Choose an image file.');
                      event.target.value = '';
                      return;
                    }
                    if (file.size > 5 * 1024 * 1024) {
                      toast.error('Choose an image smaller than 5 MB.');
                      event.target.value = '';
                      return;
                    }
                    setAvatarPreview(URL.createObjectURL(file));
                  }}
                />
              </label>
              <p className="max-w-md text-xs leading-relaxed text-white/40">
                Image files can be previewed here. To save an avatar, enter its hosted image URL
                below; this API does not provide file uploads.
              </p>
            </div>
            <Field
              label="Display name"
              error={form.formState.errors.name?.message}
              {...form.register('name')}
            />
            <Field
              label="Avatar image URL"
              placeholder="https://..."
              error={form.formState.errors.avatar?.message}
              {...form.register('avatar')}
            />
            <Field
              as="textarea"
              rows={4}
              label="Bio"
              placeholder="A few words about your listening mood..."
              className="py-3"
              error={form.formState.errors.bio?.message}
              {...form.register('bio')}
            />
            <Field
              label="Favorite genres"
              hint="Separate genres with commas"
              placeholder="Indie, jazz, electronic"
              error={form.formState.errors.favoriteGenres?.message}
              {...form.register('favoriteGenres')}
            />
            <Button loading={update.isPending} className="mt-2">
              Save changes
            </Button>
          </form>
        </section>
        <section className="rounded-2xl border border-white/[.07] bg-panel p-6 xl:col-start-2">
          <h2 className="mb-5 font-display text-xl font-bold">Change password</h2>
          <form
            className="space-y-4"
            onSubmit={passwordForm.handleSubmit((values) => updatePassword.mutate(values))}
          >
            <Field
              type="password"
              autoComplete="current-password"
              label="Current password"
              error={passwordForm.formState.errors.currentPassword?.message}
              {...passwordForm.register('currentPassword')}
            />
            <Field
              type="password"
              autoComplete="new-password"
              label="New password"
              error={passwordForm.formState.errors.newPassword?.message}
              {...passwordForm.register('newPassword')}
            />
            <Field
              type="password"
              autoComplete="new-password"
              label="Confirm new password"
              error={passwordForm.formState.errors.confirmPassword?.message}
              {...passwordForm.register('confirmPassword')}
            />
            <Button loading={updatePassword.isPending}>Update password</Button>
          </form>
        </section>
        <ConnectedAccounts />
      </div>
    </>
  );
}
