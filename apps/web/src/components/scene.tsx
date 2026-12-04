import { sceneSrcSet, scenePath } from '@quintara/design-tokens';
import type { Scene as SceneName } from '@quintara/design-tokens';
import type { SitePhoto } from '@quintara/domain';
import { Photo } from './media';

/** A photograph from the house photography (public/photos), at the size the screen needs. */
export function Scene({ name, sizes, alt = '', eager = false, className }: { name: SceneName; sizes: string; alt?: string; eager?: boolean; className?: string }) {
  return <img className={className} src={scenePath(name)} srcSet={sceneSrcSet(name)} sizes={sizes} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />;
}

/**
 * An item's picture: its own first photograph (added by staff in the console's Photography section), or until then
 * a scene from the house photography that suits it.
 */
export function ItemImage({ photos, scene, sizes, eager = false, className }: { photos?: SitePhoto[]; scene: SceneName; sizes: string; eager?: boolean; className?: string }) {
  const own = photos?.[0];
  return own
    ? <Photo path={own.src} alt={own.alt} sizes={sizes} eager={eager} className={className} />
    : <Scene name={scene} sizes={sizes} eager={eager} className={className} />;
}
