'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { FilterChips, useQueryFilter } from '@/components/filter-chips';
import { useApi, usePermission, useResource, useSession } from '@quintara/app-core';
import { comingLabel, formatDuration } from '@quintara/domain';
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
  // The details of an episode or a programme, opened from its card or title.
  const [viewing, setViewing] = useState<{ kind: 'episode' | 'series'; id: string } | null>(null);
  const intro = useSection('tv');
  const list = series.data ?? [];
  // The featured series is the first one listed (the order staff set in the console).
  const featured = list.find((s) => s.episodes.length) ?? list[0];
  const firstEpisode = featured?.episodes[0];
  const play = (e: TvEpisode) => { setViewing(null); setPlaying(e); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const open = (kind: 'episode' | 'series', id: string) => setViewing({ kind, id });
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
                : firstEpisode.comingSoon ? <span className="btn champ is-static" aria-disabled="true">{comingLabel(firstEpisode.premieresOn)}</span>
                : firstEpisode.videoUrl ? <button className="btn champ" onClick={() => play(firstEpisode)}><Icon name="play" />{firstEpisode.positionSeconds > 0 && !firstEpisode.completed ? 'Continue' : 'Play'} · {formatDuration(firstEpisode.durationSeconds)}</button>
                : <span className="btn champ is-static" aria-disabled="true">Coming soon · {formatDuration(firstEpisode.durationSeconds)}</span>}
              <button type="button" className="btn quiet" onClick={() => open('series', featured!.id)}>About the series</button>
            </div>
          ) : null}
        </div>
      </section>
      <div className="tv-page">
        {playing ? <Player episode={playing} onClose={() => { setPlaying(null); series.reload(); }} /> : null}
        {viewing ? <TvDetails viewing={viewing} list={list} onOpen={open} onPlay={play} onClose={() => setViewing(null)} /> : null}
        {list.length > 1 ? <FilterChips label="Which series" value={seriesId} onChange={setSeries} options={[['', 'Everything'], ...list.map((s) => [s.id, s.title] as const)]} /> : null}
        {show ? (
          <div className="chips-row" role="group" aria-label="Which episodes">
            <button type="button" className="filter on" aria-pressed="true" onClick={() => setShow('')}>{SHOW_LABEL[show]} <span aria-hidden="true">×</span><span className="vh">, show everything</span></button>
          </div>
        ) : null}
        {inProgress.length ? (
          <section className="tv-series" aria-labelledby="tv-continue">
            <div className="tv-series-head"><h3 id="tv-continue">Continue watching</h3></div>
            <div className="rail tv-rail">{inProgress.map(({ s, e }) => <EpisodeCard key={e.id} episode={e} series={s} active={playing?.id === e.id} onOpen={() => open('episode', e.id)} subtitle={`${s.title} · ${formatDuration(Math.max(60, e.durationSeconds - e.positionSeconds))} left`} />)}</div>
          </section>
        ) : null}
        <ResourceView resource={series} isEmpty={(all) => all.length === 0} empty={<p className="muted">The first series is in production.</p>}>
          {() => shown.length === 0 ? <p className="muted">{show === 'continue' ? 'Nothing half-watched. Episodes you start appear here.' : show === 'watched' ? 'Episodes you finish appear here.' : show === 'new' ? 'You have seen every episode so far.' : 'Nothing in this series yet.'}</p> : shown.map((s) => {
            const episodes = s.episodes.filter(shows(show));
            const membersOnly = s.episodes.length > 0 && s.episodes.every((e) => e.locked);
            return (
              <section key={s.id} id={`series-${s.id}`} className="tv-series" aria-labelledby={`series-title-${s.id}`}>
                <div className="tv-series-head">
                  <h3 id={`series-title-${s.id}`}><button type="button" className="tv-series-open" onClick={() => open('series', s.id)}>{s.title}<span className="vh">: about the series</span></button></h3>
                  {s.comingSoon ? <span className="tag gold">{comingLabel(s.premieresOn)}</span> : membersOnly ? <span className="tag gold"><Icon name="lock" />Members</span> : <span className="muted small">{s.episodes.length} episode{s.episodes.length === 1 ? '' : 's'}</span>}
                </div>
                <div className="rail tv-rail">
                  {episodes.map((e) => <EpisodeCard key={e.id} episode={e} series={s} active={playing?.id === e.id} onOpen={() => open('episode', e.id)} />)}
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
function EpisodeCard({ episode: e, series: s, active, onOpen, subtitle }: { episode: TvEpisode; series: TvSeries; active: boolean; onOpen: () => void; subtitle?: string }) {
  const percent = e.completed ? 100 : Math.round((e.positionSeconds / e.durationSeconds) * 100);
  const still = e.imagePath ?? s.imagePath;
  const status = e.comingSoon ? comingLabel(e.premieresOn) : e.locked ? 'Members' : e.videoUrl ? (e.completed ? 'Watched' : null) : 'Coming soon';
  const body = (
    <>
      <div className="ph r169">
        {still ? <Photo path={still} sizes="(max-width: 760px) 78vw, 32vw" /> : <ItemImage scene={sceneFor(`${e.title} ${e.summary}`, e.id)} sizes="(max-width: 760px) 78vw, 32vw" />}
        {e.locked ? <span className="tr tag gold glass"><Icon name="lock" /><span className="vh">Members</span></span> : null}
        {e.videoUrl && !e.locked ? <span className="tv-play" aria-hidden="true"><Icon name="play" /></span> : null}
        {e.comingSoon ? <span className="tl"><span className="tag gold glass">Coming soon</span></span> : null}
        {percent > 0 && !e.completed ? <div className="progress" aria-hidden="true"><i style={{ width: `${percent}%` }} /></div> : null}
      </div>
      <div className="meta">
        <h4>{e.number}. {e.title}</h4>
        <p className="small muted">{subtitle ?? formatDuration(e.durationSeconds)}{status ? <> · <span className={e.locked ? 'tv-gold' : ''}>{status}</span></> : null}{active ? ' · Playing' : ''}</p>
      </div>
    </>
  );
  // Every card opens the episode's details (and from there, Play). The visible title, length and status are its name.
  return <button type="button" className="tv-card" onClick={onOpen}>{body}<span className="vh">. See the details</span></button>;
}

/**
 * The details of an episode (its still, programme, length, who can watch, description, and Play, the way to
 * membership, or when it is coming) or of a programme (its description and every episode). Escape, Close or a tap
 * outside closes it.
 */
function TvDetails({ viewing, list, onOpen, onPlay, onClose }: {
  viewing: { kind: 'episode' | 'series'; id: string }; list: TvSeries[];
  onOpen: (kind: 'episode' | 'series', id: string) => void; onPlay: (e: TvEpisode) => void; onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closing.current(); };
    window.addEventListener('keydown', onKey);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = before; opener?.focus?.(); };
  }, []);
  // Focus moves to Close each time another episode or programme is shown in the same panel.
  useEffect(() => { close.current?.focus(); }, [viewing.kind, viewing.id]);
  const series = viewing.kind === 'series' ? list.find((s) => s.id === viewing.id) : list.find((s) => s.episodes.some((e) => e.id === viewing.id));
  const episode = viewing.kind === 'episode' ? series?.episodes.find((e) => e.id === viewing.id) : undefined;
  const still = episode?.imagePath ?? series?.imagePath ?? null;
  const scene = sceneFor(`${episode?.title ?? series?.title ?? ''} ${episode?.summary ?? series?.summary ?? ''}`, episode?.id ?? series?.id ?? 'tv');
  return (
    <div className="piece-scrim" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="piece-sheet tv-sheet" role="dialog" aria-modal="true" aria-labelledby="tv-view-title">
        <button ref={close} type="button" className="link piece-close" onClick={onClose}>Close</button>
        {!series ? <p id="tv-view-title">This is no longer showing.</p> : (
          <>
            <div className="ph r169 tv-sheet-still">
              {still ? <Photo path={still} eager sizes="(max-width: 960px) 92vw, 60rem" /> : <ItemImage scene={scene} eager sizes="(max-width: 960px) 92vw, 60rem" />}
              {(episode ?? series).comingSoon ? <span className="tl"><span className="tag gold glass">{comingLabel((episode ?? series).premieresOn)}</span></span> : null}
            </div>
            {episode ? (
              <div className="piece-info">
                <p className="maker"><button type="button" className="link" onClick={() => onOpen('series', series.id)}>{series.title}</button> · Episode {episode.number}</p>
                <h2 id="tv-view-title">{episode.title}</h2>
                <p className="muted">{[formatDuration(episode.durationSeconds), episode.audience === 'public' ? 'Open to everyone' : 'For members', episode.comingSoon ? comingLabel(episode.premieresOn) : episode.completed ? 'Watched' : episode.positionSeconds > 0 ? `${formatDuration(Math.max(60, episode.durationSeconds - episode.positionSeconds))} left` : null].filter(Boolean).join(' · ')}</p>
                {episode.summary ? <p>{episode.summary}</p> : null}
                <div className="row">
                  {episode.comingSoon ? <span className="btn champ is-static" aria-disabled="true">{comingLabel(episode.premieresOn)}</span>
                    : episode.locked ? <Link className="btn champ" href="/apply"><Icon name="lock" />Apply for membership to watch</Link>
                    : episode.videoUrl ? <button type="button" className="btn champ" onClick={() => onPlay(episode)}><Icon name="play" />{episode.positionSeconds > 0 && !episode.completed ? 'Continue' : 'Play'} · {formatDuration(episode.durationSeconds)}</button>
                    : <span className="btn champ is-static" aria-disabled="true">Coming soon</span>}
                </div>
              </div>
            ) : (
              <div className="piece-info">
                <p className="maker">Quintara TV · {series.episodes.length} episode{series.episodes.length === 1 ? '' : 's'}</p>
                <h2 id="tv-view-title">{series.title}</h2>
                {series.comingSoon ? <p className="muted">{comingLabel(series.premieresOn)}</p> : null}
                {series.summary ? <p>{series.summary}</p> : null}
              </div>
            )}
            {series.episodes.length ? (
              <section aria-label={episode ? `More from ${series.title}` : 'Episodes'}>
                <h3 className="tv-sheet-h">{episode ? `More from ${series.title}` : 'Episodes'}</h3>
                <ol className="tv-sheet-list">
                  {series.episodes.filter((e) => e.id !== episode?.id).map((e) => (
                    <li key={e.id}>
                      <button type="button" onClick={() => onOpen('episode', e.id)}>
                        <b>{e.number}. {e.title}</b>
                        <small>{[formatDuration(e.durationSeconds), e.comingSoon ? comingLabel(e.premieresOn) : e.locked ? 'Members' : e.completed ? 'Watched' : null].filter(Boolean).join(' · ')}</small>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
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
