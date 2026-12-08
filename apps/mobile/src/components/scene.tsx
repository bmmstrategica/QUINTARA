import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { Image } from 'react-native';
import type { ImageSourcePropType, ImageStyle, StyleProp } from 'react-native';
import { useResource } from '@quintara/app-core';
import type { Scene as SceneName } from '@quintara/design-tokens';
import type { HousePhotos, SitePhoto } from '@quintara/domain';
import { Photo } from '@/components/photo';

/** The house photographs from the approved design, bundled with the app (Unsplash licence; see docs/PHOTO-CREDITS.md). */
const SCENES: Partial<Record<SceneName, ImageSourcePropType>> = {
  'atlantic-air': require('../../assets/photos/atlantic-air.jpg'),
  'boutique': require('../../assets/photos/boutique.jpg'),
  'boutique-window': require('../../assets/photos/boutique-window.jpg'),
  'knitwear': require('../../assets/photos/knitwear.jpg'),
  'ring': require('../../assets/photos/ring.jpg'),
  'street-style': require('../../assets/photos/street-style.jpg'),
  'tailoring': require('../../assets/photos/tailoring.jpg'),
  'aura': require('../../assets/photos/aura.jpg'),
  'aura2': require('../../assets/photos/aura2.jpg'),
  'breakfast': require('../../assets/photos/breakfast.jpg'),
  'candle-smoke': require('../../assets/photos/candle-smoke.jpg'),
  'candle': require('../../assets/photos/candle.jpg'),
  'cape-town': require('../../assets/photos/cape-town.jpg'),
  'cape-town2': require('../../assets/photos/cape-town2.jpg'),
  'cardcase': require('../../assets/photos/cardcase.jpg'),
  'chauffeur': require('../../assets/photos/chauffeur.jpg'),
  'dinner': require('../../assets/photos/dinner.jpg'),
  'dinner2': require('../../assets/photos/dinner2.jpg'),
  'dinner3': require('../../assets/photos/dinner3.jpg'),
  'dinner4': require('../../assets/photos/dinner4.jpg'),
  'durban': require('../../assets/photos/durban.jpg'),
  'durban2': require('../../assets/photos/durban2.jpg'),
  'fragrance': require('../../assets/photos/fragrance.jpg'),
  'gallery': require('../../assets/photos/gallery.jpg'),
  'golf': require('../../assets/photos/golf.jpg'),
  'johannesburg': require('../../assets/photos/johannesburg.jpg'),
  'johannesburg2': require('../../assets/photos/johannesburg2.jpg'),
  'lounge': require('../../assets/photos/lounge.jpg'),
  'penthouse': require('../../assets/photos/penthouse.jpg'),
  'print': require('../../assets/photos/print.jpg'),
  'safari': require('../../assets/photos/safari.jpg'),
  'scarf': require('../../assets/photos/scarf.jpg'),
  'spa': require('../../assets/photos/spa.jpg'),
  'spa2': require('../../assets/photos/spa2.jpg'),
  'sunglasses': require('../../assets/photos/sunglasses.jpg'),
  'tennis': require('../../assets/photos/tennis.jpg'),
  'throw': require('../../assets/photos/throw.jpg'),
  'villa': require('../../assets/photos/villa.jpg'),
  'villa2': require('../../assets/photos/villa2.jpg'),
  'villa3': require('../../assets/photos/villa3.jpg'),
  'weekender': require('../../assets/photos/weekender.jpg'),
  'winelands': require('../../assets/photos/winelands.jpg'),
  'yacht': require('../../assets/photos/yacht.jpg'),
  'yacht2': require('../../assets/photos/yacht2.jpg'),
};

const HouseContext = createContext<HousePhotos>({});

/** Loads the photographs staff put in place of the house photography for the city being viewed (the console's Photography section). */
export function HousePhotosProvider({ children }: { children: ReactNode }) {
  const house = useResource((api) => api.getHousePhotos());
  return <HouseContext.Provider value={house.data ?? {}}>{children}</HouseContext.Provider>;
}

/** A house photograph (or staff's replacement for it), for an item until staff add its own. */
export function Scene({ name, style }: { name: SceneName; style?: StyleProp<ImageStyle> }) {
  const own = useContext(HouseContext)[name];
  if (own) return <Photo path={own.src} label={own.alt || undefined} style={style} />;
  const source = SCENES[name] ?? SCENES['cape-town']!;
  return <Image source={source} resizeMode="cover" accessibilityIgnoresInvertColors style={style} />;
}

/** The item's own cover photograph when it has one, otherwise the house photograph that suits it. */
export function ItemImage({ photos, scene, style }: { photos?: SitePhoto[]; scene: SceneName; style?: StyleProp<ImageStyle> }) {
  const own = photos?.[0];
  return own ? <Photo path={own.src} label={own.alt || undefined} style={style} /> : <Scene name={scene} style={style} />;
}
