import { useState } from 'react';
import { Image, PixelRatio, ScrollView, View, useWindowDimensions } from 'react-native';
import type { ImageStyle, StyleProp } from 'react-native';
import { photoUrl } from '@quintara/domain';
import type { SitePhoto } from '@quintara/domain';
import { Muted } from '@/components/ui';
import { useTheme } from '@/theme';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

/**
 * A photograph at the sharpness the screen can show. The width it is shown at, times the screen's pixel
 * density, decides which stored copy is fetched: crisp on a 3x display, without sending a phone the full-size file.
 * Until the photograph has been measured, it assumes the full width of the window.
 */
export function Photo({ path, style, label, fraction = 1 }: { path: string; style?: StyleProp<ImageStyle>; label?: string; fraction?: number }) {
  const window = useWindowDimensions();
  const [width, setWidth] = useState(window.width * fraction);
  // Rounded up to a 120 dp step, so a small change in layout does not fetch the picture again.
  const pixels = PixelRatio.getPixelSizeForLayoutSize(Math.ceil(width / 120) * 120);
  const uri = /^(data:|https?:|file:)/.test(path) ? path : photoUrl(API_URL, path, pixels);
  return (
    <Image
      source={{ uri }}
      onLayout={(event) => { const w = event.nativeEvent.layout.width; if (w > 0 && Math.abs(w - width) > 1) setWidth(w); }}
      accessibilityIgnoresInvertColors
      accessible={Boolean(label)}
      accessibilityLabel={label}
      resizeMode="cover"
      fadeDuration={200}
      style={style}
    />
  );
}

/**
 * The photographs of an experience, partner or service, added in the console's Photography section: the cover full
 * width, the others in a strip to swipe through, with captions and credits. Renders nothing when there are none.
 */
export function PhotoStrip({ photos }: { photos?: SitePhoto[] }) {
  const { color, radius, space } = useTheme();
  if (!photos?.length) return null;
  const [cover, ...rest] = photos;
  const frame = { borderRadius: radius.md, backgroundColor: color.surface };
  return (
    <View style={{ gap: space.sm }}>
      <Photo path={cover!.src} label={cover!.alt || undefined} style={[frame, { width: '100%', aspectRatio: 3 / 2 }]} />
      {cover!.caption || cover!.credit ? <Muted>{[cover!.caption, cover!.credit ? `Photograph: ${cover!.credit}` : ''].filter(Boolean).join('. ')}</Muted> : null}
      {rest.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {rest.map((p) => (
            <View key={p.id} style={{ width: 240, gap: 4 }}>
              <Photo path={p.src} label={p.alt || undefined} fraction={0.6} style={[frame, { width: 240, aspectRatio: 3 / 2 }]} />
              {p.caption || p.credit ? <Muted numberOfLines={2}>{[p.caption, p.credit ? `Photograph: ${p.credit}` : ''].filter(Boolean).join('. ')}</Muted> : null}
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}
