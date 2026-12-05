'use client';

import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { sceneSrcSet, scenePath } from '@quintara/design-tokens';
import type { Scene as SceneName } from '@quintara/design-tokens';
import { useResource } from '@quintara/app-core';
import { photoFocus } from '@quintara/domain';
import type { HousePhotos, SitePhoto } from '@quintara/domain';
import { Photo } from './media';

const HouseContext = createContext<HousePhotos>({});

/**
 * Loads, once per page, the photographs staff have put in place of the house photography for the city being viewed
 * (the console's Photography section, House photographs). Until they arrive, or if they cannot be read, the
 * photographs the app ships with are shown.
 */
export function HousePhotosProvider({ children }: { children: ReactNode }) {
  const house = useResource((api) => api.getHousePhotos());
  return <HouseContext.Provider value={house.data ?? {}}>{children}</HouseContext.Provider>;
}

/** The city's replacement for a scene, if staff have added one. */
export const useHousePhoto = (name: SceneName) => useContext(HouseContext)[name];

/** Holds a staff photograph on the point chosen in the console, when it is not the centre. */
export const focusStyle = (p: SitePhoto) => { const at = photoFocus(p); return at ? { objectPosition: at } : undefined; };

/** A photograph from the house photography (public/photos, or staff's replacement), at the size the screen needs. */
export function Scene({ name, sizes, alt = '', eager = false, className }: { name: SceneName; sizes: string; alt?: string; eager?: boolean; className?: string }) {
  const own = useHousePhoto(name);
  if (own) return <Photo key={own.src} path={own.src} alt={alt ? alt : own.alt} sizes={sizes} eager={eager} className={className} style={focusStyle(own)} />;
  return <img className={className} src={scenePath(name)} srcSet={sceneSrcSet(name)} sizes={sizes} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />;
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
