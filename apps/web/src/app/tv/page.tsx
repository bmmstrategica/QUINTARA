'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { FilterChips, useQueryFilter } from '@/components/filter-chips';
import { useApi, usePermission, useResource, useSession } from '@quintara/app-core';
import { formatDuration } from '@quintara/domain';
import type { TvEpisode, TvSeries } from '@quintara/domain';
import { ResourceView } from '@/components/states';
import { Photo } from '@/components/media';
import { ItemImage, Scene } from '@/components/scene';
import { sceneFor } from '@quintara/design-tokens';
import { useSection } from '@/components/section-copy';
import { Icon } from '@/components/header';

export default function TvPage() {
  return <Suspense><Tv /></Suspense>;
}

type Show = 'continue' | 'new' | 'watched';
const SHOW_LABEL: Record<Show, string> = { continue: 'Continue watching', new: 'New to you', watched: 'Watched' };
const shows = (show: Show | null) => (e: TvEpisode) => show === null
  || (show === 'continue' ? e.positionSeconds > 0 && !e.completed : show === 'watched' ? e.completed : e.positionSeconds === 0 && !e.completed);

/**
 * As the approved mockup: the featured series opens the page as a full-width film still, with a chip for each series
 * below it; then "Continue watching", and a row of episodes for each series. The menu's Media filters arrive as
 * ?show=continue, ?show=new or ?show=watched and narrow the episodes; ?series= shows one series.
 */
function Tv() {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  // Continue watching and Watched need an account; anyone can see what is new to them.
  const [value, setShow] = useQueryFilter<Show>('show', signedIn ? ['continue', 'new', 'watched'] : ['new']);
  const show = value || null;
  const [seriesId, setSeries] = useQueryFilter('series');
  const series = useResource((api) => api.listTvSeries());
  const [playing, setPlaying] = useState<TvEpisode | null>(null);
  const intro = useSection('tv');
  const list = series.data ?? [];
  // The featured series is the first one listed (the order staff set in the console).
  const featured = list.find((s) => s.episodes.length) ?? list[0];
  const firstEpisode = featured?.episodes[0];
  const play = (e: TvEpisode) => { setPlaying(e); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const shown = list.filter((s) => (!seriesId || s.id === seriesId) && s.episodes.some(shows(show)));
  const inProgress = signedIn && !show && !seriesId ? list.flatMap((s) => s.episodes.filter((e) => e.positionSeconds > 0 && !e.completed && !e.locked).map((e) => ({ s, e }))) : [];
  return (
    <>
      <section className="cine bleed top-hero tv-hero" aria-labelledby="tv-title">
        {featured?.imagePath ? <Photo path={featured.imagePath} sizes="100vw" eager /> : <Scene name="aura" sizes="100vw" eager />}
        <div className="zone-inner">
          <p className="kick">Quintara TV{featured ? ' · Featured series' : ''}</p>
          <h1 id="tv-title">{featured?.title ?? 'Quintara TV'}</h1>
          <p className="lede">{featured?.summary || intro.description}</p>
          {firstEpisode ? (
            <div className="row hero-actions">
              {firstEpisode.locked ? <Link className="btn champ" href="/apply"><Icon name="lock" />For members</Link>
                : firstEpisode.videoUrl ? <button className="btn champ" onClick={() => play(firstEpisode)}><Icon name="play" />{firstEpisode.positionSeconds > 0 && !firstEpisode.completed ? 'Continue' : 'Play'} · {formatDuration(firstEpisode.durationSeconds)}</button>
                : <span className="btn champ is-static" aria-disabled="true">Coming soon · {formatDuration(firstEpisode.durationSeconds)}</span>}
              <a className="btn quiet" href={`#series-${featured!.id}`}>Episodes</a>
            </div>
          ) : null}
        </div>
      </section>
      <div className="tv-page">
        {playing ? <Player episode={playing} onClose={() => { setPlaying(null); series.reload(); }} /> : null}
        {list.length > 1 ? <FilterChips label="Which series" value={seriesId} onChange={setSeries} options={[['', 'Everything'], ...list.map((s) => [s.id, s.title] as const)]} /> : null}
        {show ? (
          <div className="chips-row" role="group" aria-label="Which episodes">
            <button type="button" className="filter on" aria-pressed="true" onClick={() => setShow('')}>{SHOW_LABEL[show]} <span aria-hidden="true">×</span><span className="vh">, show everything</span></button>
          </div>
        ) : null}
        {inProgress.length ? (
          <section className="tv-series" aria-labelledby="tv-continue">
            <div className="tv-series-head"><h3 id="tv-continue">Continue watching</h3></div>
            <div className="rail tv-rail">{inProgress.map(({ s, e }) => <EpisodeCard key={e.id} episode={e} series={s} active={playing?.id === e.id} onPlay={() => play(e)} subtitle={`${s.title} · ${formatDuration(Math.max(60, e.durationSeconds - e.positionSeconds))} left`} />)}</div>
          </section>
        ) : null}
        <ResourceView resource={series} isEmpty={(all) => all.length === 0} empty={<p className="muted">The first series is in production.</p>}>
          {() => shown.length === 0 ? <p className="muted">{show === 'continue' ? 'Nothing half-watched. Episodes you start appear here.' : show === 'watched' ? 'Episodes you finish appear here.' : show === 'new' ? 'You have seen every episode so far.' : 'Nothing in this series yet.'}</p> : shown.map((s) => {
            const episodes = s.episodes.filter(shows(show));
            const membersOnly = s.episodes.length > 0 && s.episodes.every((e) => e.locked);
            return (
              <section key={s.id} id={`series-${s.id}`} className="tv-series" aria-labelledby={`series-title-${s.id}`}>
                <div className="tv-series-head">
                  <h3 id={`series-title-${s.id}`}>{s.title}</h3>
                  {membersOnly ? <span className="tag gold"><Icon name="lock" />Members</span> : <span className="muted small">{s.episodes.length} episode{s.episodes.length === 1 ? '' : 's'}</span>}
                </div>
                <div className="rail tv-rail">
                  {episodes.map((e) => <EpisodeCard key={e.id} episode={e} series={s} active={playing?.id === e.id} onPlay={() => play(e)} />)}
                </div>
              </section>
            );
          })}
        </ResourceView>
      </div>
    </>
  );
}

/** One episode as a 16:9 still, with its number and title below. Without a still of its own it shows its series'. */
function EpisodeCard({ episode: e, series: s, active, onPlay, subtitle }: { episode: TvEpisode; series: TvSeries; active: boolean; onPlay: () => void; subtitle?: string }) {
  const percent = e.completed ? 100 : Math.round((e.positionSeconds / e.durationSeconds) * 100);
  const still = e.imagePath ?? s.imagePath;
  const status = e.locked ? 'Members' : e.videoUrl ? (e.completed ? 'Watched' : null) : 'Coming soon';
  const body = (
    <>
      <div className="ph r169">
        {still ? <Photo path={still} sizes="(max-width: 760px) 78vw, 32vw" /> : <ItemImage scene={sceneFor(`${e.title} ${e.summary}`, e.id)} sizes="(max-width: 760px) 78vw, 32vw" />}
        {e.locked ? <span className="tr tag gold glass"><Icon name="lock" /><span className="vh">Members</span></span> : null}
        {e.videoUrl && !e.locked ? <span className="tv-play" aria-hidden="true"><Icon name="play" /></span> : null}
        {percent > 0 && !e.completed ? <div className="progress" aria-hidden="true"><i style={{ width: `${percent}%` }} /></div> : null}
      </div>
      <div className="meta">
        <h4>{e.number}. {e.title}</h4>
        <p className="small muted">{subtitle ?? formatDuration(e.durationSeconds)}{status ? <> · <span className={e.locked ? 'tv-gold' : ''}>{status}</span></> : null}{active ? ' · Playing' : ''}</p>
      </div>
    </>
  );
  // The visible title, length and status are the card's name; screen readers also hear what it does.
  if (e.locked) return <Link className="tv-card" href="/apply">{body}<span className="vh">. Apply for membership to watch</span></Link>;
  if (e.videoUrl) return <button type="button" className="tv-card" onClick={onPlay} disabled={active}>{body}<span className="vh">. Play</span></button>;
  return <article className="tv-card is-static">{body}</article>;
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
