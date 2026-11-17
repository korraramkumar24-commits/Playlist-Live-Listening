import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Disc3, Music2, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { aiApi } from '../api/aiApi';
import { getErrorMessage } from '../api/client';
import PageHeader from '../components/layout/PageHeader';
import Button from '../components/ui/Button';
import Field from '../components/ui/Field';
import EmptyState from '../components/ui/EmptyState';

const prompts = [
  'A rainy Sunday with old soul records',
  'Late-night synths for the ride home',
  'Golden-hour indie, no skips',
];

export default function AssistantPage() {
  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState(null);
  const generate = useMutation({
    mutationFn: (value) => aiApi.generatePlaylist({ prompt: value }),
    onSuccess: (response) => setResult(response),
    onError: (error) => toast.error(getErrorMessage(error)),
  });
  const suggestions = result?.tracks || result?.suggestions || result?.playlist?.tracks || [];
  return (
    <>
      <PageHeader
        eyebrow="Your music, reimagined"
        title="Ask the DJ."
        description="Describe a feeling, a place, or a time of night. We'll find the tracks that fit."
      />
      <section className="relative overflow-hidden rounded-[28px] border border-white/[.08] bg-panel p-6 sm:p-10">
        <div className="absolute -right-20 -top-24 h-72 w-72 rounded-full bg-violet/[.12] blur-[80px]" />
        <div className="relative mx-auto max-w-3xl">
          <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet/15 text-violet">
            <Sparkles size={22} />
          </div>
          <p className="text-xs font-bold uppercase tracking-[.2em] text-violet">
            AI playlist generator
          </p>
          <h2 className="mt-3 font-display text-3xl font-extrabold sm:text-4xl">
            What's the feeling?
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/45">
            The more specific the mood, the more personal the mix. Save what you like to your
            library after.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (prompt.trim()) generate.mutate(prompt.trim());
            }}
            className="mt-7"
          >
            <Field
              as="textarea"
              rows={4}
              label="Describe your playlist"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="A warm, nostalgic mix for watching the city lights pass by on the train..."
              className="resize-y py-3"
            />
            <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex flex-wrap gap-2">
                {prompts.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setPrompt(suggestion)}
                    className="rounded-full border border-white/[.08] px-3 py-2 text-xs text-white/45 transition hover:border-violet/30 hover:text-white"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
              <Button
                loading={generate.isPending}
                disabled={!prompt.trim()}
                type="submit"
                className="shrink-0"
              >
                Make me a mix <ArrowRight size={16} />
              </Button>
            </div>
          </form>
        </div>
      </section>
      {result && (
        <section className="mt-8 rounded-2xl border border-white/[.07] bg-panel p-5 sm:p-7">
          <div className="mb-5 flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent/10 text-accent">
              <Disc3 size={20} />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[.2em] text-accent">
                Made for your mood
              </p>
              <h2 className="font-display text-xl font-bold">
                {result.name || result.playlist?.name || 'Your new mix'}
              </h2>
            </div>
          </div>
          {suggestions.length ? (
            <div className="divide-y divide-white/[.05]">
              {suggestions.map((item, index) => {
                const track = item.track || item;
                return (
                  <div
                    key={track._id || track.externalId || index}
                    className="flex items-center gap-3 py-3"
                  >
                    <span className="w-5 text-center text-xs text-white/30">{index + 1}</span>
                    {track.artwork || track.coverUrl ? (
                      <img
                        src={track.artwork || track.coverUrl}
                        alt=""
                        className="h-11 w-11 rounded-lg object-cover"
                      />
                    ) : (
                      <div className="grid h-11 w-11 place-items-center rounded-lg bg-white/5 text-white/40">
                        <Music2 size={17} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{track.title}</p>
                      <p className="truncate text-xs text-white/40">{track.artist}</p>
                    </div>
                    <span className="text-xs text-white/30">{track.reason || ''}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              title="Your mix is ready"
              description={result.message || 'The assistant returned a playlist suggestion.'}
            />
          )}
        </section>
      )}
    </>
  );
}
