'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { SCENES, sceneSrcSet, scenePath } from '@quintara/design-tokens';
import type { Scene as SceneName } from '@quintara/design-tokens';
import { useMarket, useResource } from '@quintara/app-core';
import { photoFocus } from '@quintara/domain';
import type { HousePhotos, SitePhoto } from '@quintara/domain';
import { FadeImg, Photo } from './media';

interface House { photos: HousePhotos; ready: boolean }
const HouseContext = createContext<House>({ photos: {}, ready: true });
const CACHE = 'quintara-house-photos';

/**
 * Loads, once per page, the photographs staff have put in place of the house photography for the city being viewed
 * (the console's Photography section, House photographs). Until it is known whether a scene has a replacement, the
 * scene is left empty rather than showing the photograph the app ships with, which would flash and then be swapped:
 * the last answer is kept in this browser, so after the first visit the right photograph shows at once.
 */
export function HousePhotosProvider({ children }: { children: ReactNode }) {
  const { market } = useMarket();
  const key = `${CACHE}:${market?.slug ?? ''}`;
  const house = useResource((api) => api.getHousePhotos(), [key]);
  const [cached, setCached] = useState<HousePhotos | null>(null);
  useEffect(() => { try { const raw = window.localStorage.getItem(key); setCached(raw ? JSON.parse(raw) as HousePhotos : null); } catch { setCached(null); } }, [key]);
  useEffect(() => { if (house.status === 'ready') { try { window.localStorage.setItem(key, JSON.stringify(house.data)); } catch { /* private mode */ } } }, [house.status, house.data, key]);
  // The remembered answer is used only if the city's current one is slow to arrive: shown at once, it would flash a
  // photograph staff have since replaced.
  const [slow, setSlow] = useState(false);
  useEffect(() => { setSlow(false); const t = window.setTimeout(() => setSlow(true), 1200); return () => window.clearTimeout(t); }, [key]);
  const value = useMemo<House>(() => house.status === 'ready' ? { photos: house.data, ready: true }
    : house.status === 'error' ? { photos: cached ?? {}, ready: true }
    : { photos: cached ?? {}, ready: slow && cached !== null }, [house.status, house.data, cached, slow]);
  return <HouseContext.Provider value={value}>{children}</HouseContext.Provider>;
}

/** The city's replacement for a scene, if staff have added one. */
export const useHousePhoto = (name: SceneName) => useContext(HouseContext).photos[name];

/** Holds a staff photograph on the point chosen in the console, when it is not the centre. */
export const focusStyle = (p: SitePhoto) => { const at = photoFocus(p); return at ? { objectPosition: at } : undefined; };

/** A photograph from the house photography (public/photos, or staff's replacement), at the size the screen needs. */
export function Scene({ name, sizes, alt = '', eager = false, className }: { name: SceneName; sizes: string; alt?: string; eager?: boolean; className?: string }) {
  const { photos, ready } = useContext(HouseContext);
  const own = photos[name];
  // Not yet known: an empty frame (the page's own background), never the shipped photograph about to be replaced.
  if (!ready) return <span className={`scene-wait${className ? ` ${className}` : ''}`} role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} />;
  if (own) return <Photo key={own.src} path={own.src} alt={alt ? alt : own.alt} sizes={sizes} eager={eager} className={className} style={focusStyle(own)} />;
  return <FadeImg className={className} src={scenePath(name)} srcSet={sceneSrcSet(name)} sizes={sizes} alt={alt} loading={eager ? 'eager' : 'lazy'} />;
}

/**
 * An item's picture: its own first photograph (added by staff in the console's Photography section), or until then
 * a scene from the house photography that suits it.
 */
export function ItemImage({ photos, scene, sizes, eager = false, className }: { photos?: SitePhoto[]; scene: SceneName; sizes: string; eager?: boolean; className?: string }) {
  const own = photos?.[0];
  return own
    ? <Photo path={own.src} alt={own.alt} sizes={sizes} eager={eager} className={className} style={focusStyle(own)} />
    : <Scene name={scene} sizes={sizes} eager={eager} className={className} />;
}

/** A scene named in data (a package and its parts): known names only, Cape Town otherwise. */
export const sceneOf = (s: string): SceneName => ((SCENES as readonly string[]).includes(s) ? s : 'cape-town') as SceneName;
