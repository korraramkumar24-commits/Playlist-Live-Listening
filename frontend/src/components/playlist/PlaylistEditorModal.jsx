import { useEffect, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Modal from '../ui/Modal';

export default function PlaylistEditorModal({
  open,
  onClose,
  initialPlaylist,
  onSubmit,
  isPending = false,
}) {
  const [values, setValues] = useState({
    name: '',
    description: '',
    coverImage: '',
    isPublic: false,
  });
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setValues({
      name: initialPlaylist?.name || '',
      description: initialPlaylist?.description || '',
      coverImage: initialPlaylist?.coverImage || initialPlaylist?.coverUrl || '',
      isPublic: Boolean(initialPlaylist?.isPublic),
    });
    setError('');
  }, [open, initialPlaylist]);

  const submit = (event) => {
    event.preventDefault();
    if (values.name.trim().length < 1) {
      setError('Add a name for your playlist.');
      return;
    }
    if (values.name.length > 100 || values.description.length > 500) {
      setError('Playlist name must be under 100 characters and description under 500.');
      return;
    }
    if (
      values.coverImage &&
      (!URL.canParse(values.coverImage) || !/^https?:\/\//i.test(values.coverImage))
    ) {
      setError('Enter a valid cover image URL.');
      return;
    }
    setError('');
    onSubmit({
      name: values.name.trim(),
      description: values.description.trim(),
      coverImage: values.coverImage.trim(),
      isPublic: values.isPublic,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialPlaylist ? 'Edit playlist' : 'Create a playlist'}
    >
      <form className="space-y-4" onSubmit={submit}>
        <Field
          label="Playlist name"
          value={values.name}
          onChange={(event) => setValues({ ...values, name: event.target.value })}
          maxLength={100}
          required
        />
        <Field
          as="textarea"
          rows={3}
          label="Description"
          value={values.description}
          onChange={(event) => setValues({ ...values, description: event.target.value })}
          maxLength={500}
          className="py-3"
        />
        <Field
          label="Cover image URL"
          type="url"
          placeholder="https://..."
          value={values.coverImage}
          onChange={(event) => setValues({ ...values, coverImage: event.target.value })}
        />
        <div className="overflow-hidden rounded-xl border border-white/[.08] bg-black/20">
          {values.coverImage ? (
            <img
              src={values.coverImage}
              alt="Playlist cover preview"
              className="aspect-[2/1] w-full object-cover"
              onError={() => setError('This cover image could not be previewed.')}
            />
          ) : (
            <div className="grid aspect-[2/1] place-items-center text-white/30">
              <span className="flex items-center gap-2 text-sm">
                <ImagePlus size={18} /> Cover preview
              </span>
            </div>
          )}
        </div>
        <label className="flex items-center gap-3 rounded-xl border border-white/[.08] p-3 text-sm text-white/70">
          <input
            type="checkbox"
            className="h-4 w-4 accent-lime-300"
            checked={values.isPublic}
            onChange={(event) => setValues({ ...values, isPublic: event.target.checked })}
          />
          Make this playlist public
        </label>
        {error && (
          <p className="text-sm text-rose-300" role="alert">
            {error}
          </p>
        )}
        <Button loading={isPending} className="w-full" type="submit">
          {initialPlaylist ? 'Save changes' : 'Create playlist'}
        </Button>
      </form>
    </Modal>
  );
}
