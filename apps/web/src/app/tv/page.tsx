'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { FilterChips, useQueryFilter } from '@/components/filter-chips';
import { useApi, usePermission, useResource, useSession } from '@quintara/app-core';
import { formatDuration } from '@quintara/domain';
import type { TvEpisode } from '@quintara/domain';
import { ResourceView } from '@/components/states';
import { Photo } from '@/components/media';
import { ItemImage, Scene } from '@/components/scene';
import { sceneFor } from '@quintara/design-tokens';
import { useSection } from '@/components/section-copy';

export default function TvPage() {
  return <Suspense><Tv /></Suspense>;
}

type Show = 'continue' | 'new' | 'watched';
const SHOW_LABEL: Record<Show, string> = { continue: 'Continue watching', new: 'New to you', watched: 'Watched' };
const shows = (show: Show | null) => (e: TvEpisode) => show === null
  || (show === 'continue' ? e.positionSeconds > 0 && !e.completed : show === 'watched' ? e.completed : e.positionSeconds === 0 && !e.completed);

/** The menu's Media filters arrive as ?show=continue, ?show=new or ?show=watched, and narrow the episodes listed. */
function Tv() {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  // Continue watching and Watched need an account; anyone can see what is new to them.
  const [value, setShow] = useQueryFilter<Show>('show', signedIn ? ['continue', 'new', 'watched'] : ['new']);
  const show = value || null;
  const series = useResource((api) => api.listTvSeries());
  const [playing, setPlaying] = useState<TvEpisode | null>(null);
  const intro = useSection('tv');
  return (
    <>
      <section className="cine bleed top-hero" aria-labelledby="tv-title">
        <Scene name="aura" sizes="100vw" eager />
        <div className="zone-inner">
          <p className="kick">Quintara TV</p>
          <h1 id="tv-title">Stories from inside the house.</h1>
          <p className="lede">{intro.description}</p>
        </div>
      </section>
      <div style={{ height: '2rem' }} />
      {playing ? <Player episode={playing} onClose={() => { setPlaying(null); series.reload(); }} /> : null}
      <FilterChips label="Which episodes" value={value} onChange={setShow} options={[['', 'Everything'], ...(signedIn ? [['continue', SHOW_LABEL.continue] as const] : []), ['new', SHOW_LABEL.new], ...(signedIn ? [['watched', SHOW_LABEL.watched] as const] : [])]} />
      <ResourceView resource={series} isEmpty={(list) => list.length === 0} empty={<p className="muted">The first series is in production.</p>}>
        {(list) => show && !list.some((s) => s.episodes.some(shows(show))) ? <p className="muted">{show === 'continue' ? 'Nothing half-watched. Episodes you start appear here.' : show === 'watched' ? 'Episodes you finish appear here.' : 'You have seen every episode so far.'}</p> : list.filter((s) => s.episodes.some(shows(show))).map((s) => (
          <section key={s.id} className="series" aria-label={s.title}>
            <div className="series-head">
              {s.imagePath ? <div className="ph r169"><Photo path={s.imagePath} sizes="(max-width: 760px) 90vw, 420px" /></div> : null}
              <div><p className="kick">Series</p><h2>{s.title}</h2><p className="lede">{s.summary}</p></div>
            </div>
            <div className="epgrid">
              {s.episodes.filter(shows(show)).map((e) => <EpisodeRow key={e.id} episode={e} active={playing?.id === e.id} onPlay={() => { setPlaying(e); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />)}
            </div>
          </section>
        ))}
      </ResourceView>
    </>
  );
}

function EpisodeRow({ episode: e, active, onPlay }: { episode: TvEpisode; active: boolean; onPlay: () => void }) {
  const percent = e.completed ? 100 : Math.round((e.positionSeconds / e.durationSeconds) * 100);
  return (
    <article className="item-row ep" aria-label={`Episode ${e.number}. ${e.title}`}>
      <div className="ph r169">
        {e.imagePath ? <Photo path={e.imagePath} sizes="(max-width: 760px) 90vw, 360px" /> : <ItemImage scene={sceneFor(`${e.title} ${e.summary}`, e.id)} sizes="(max-width: 760px) 90vw, 360px" />}
        <div className="tl"><span className="tag glass">Episode {e.number}</span></div>
        {percent > 0 && !e.completed ? <div className="progress" aria-hidden="true"><i style={{ width: `${percent}%` }} /></div> : null}
      </div>
      <div className="ep-body">
        <h3>{e.title}</h3>
        <p>{e.summary}</p>
        <div className="facts row">
          <span>{formatDuration(e.durationSeconds)}</span>
          {e.audience === 'public' ? <span className="tag">Open to all</span> : <span className="tag gold">Members</span>}
          {e.completed ? <span className="tag positive">Watched</span> : percent > 0 ? <span className="muted">{percent}% watched</span> : null}
        </div>
      </div>
      <div className="actions">
        {e.locked ? <Link className="btn quiet small" href="/apply">For members</Link>
          : e.videoUrl ? <button className="btn small" disabled={active} onClick={onPlay}>{active ? 'Playing' : e.positionSeconds > 0 && !e.completed ? 'Continue' : 'Play'}</button>
          : <span className="tag">Coming soon</span>}
      </div>
    </article>
  );
}

/** Plays one episode, starting where the member stopped and remembering their place every few seconds. */
function Player({ episode, onClose }: { episode: TvEpisode; onClose: () => void }) {
  const api = useApi();
  const canSave = usePermission('tv.watch');
  const video = useRef<HTMLVideoElement>(null);
  const saved = useRef(episode.positionSeconds);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const save = () => {
      // The sample clip is shorter than the episode it stands in for, so scale its position to the episode's length.
      const share = element.duration ? element.currentTime / element.duration : 0;
      const position = Math.round(share * episode.durationSeconds);
      if (!canSave || Math.abs(position - saved.current) < 5) return;
      saved.current = position;
      void api.saveTvProgress(episode.id, position).catch(() => undefined);
    };
    const start = () => { if (!episode.completed && episode.positionSeconds > 0 && element.duration) element.currentTime = (episode.positionSeconds / episode.durationSeconds) * element.duration; };
    const timer = setInterval(save, 5000);
    element.addEventListener('loadedmetadata', start);
    element.addEventListener('pause', save);
    element.addEventListener('ended', save);
    return () => { clearInterval(timer); save(); element.removeEventListener('loadedmetadata', start); element.removeEventListener('pause', save); element.removeEventListener('ended', save); };
  }, [api, canSave, episode]);

  return (
    <section aria-label={`Now playing: ${episode.title}`} style={{ marginBottom: '2rem' }}>
      <video ref={video} key={episode.id} src={episode.videoUrl ?? undefined} controls autoPlay playsInline style={{ width: '100%', maxHeight: '70vh', background: '#000', borderRadius: 'var(--r)', border: '1px solid var(--q-line)' }} />
      <div className="row" style={{ justifyContent: 'space-between', marginTop: '0.8rem' }}>
        <div><strong style={{ fontWeight: 500 }}>Episode {episode.number}. {episode.title}</strong>{canSave ? null : <div className="muted" style={{ fontSize: '0.9rem' }}>Members keep their place across devices.</div>}</div>
        <button className="btn quiet small" onClick={onClose}>Close</button>
      </div>
    </section>
  );
}
