import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { ADMISSION_LABEL, formatDateTime } from '@quintara/domain';
import type { Experience } from '@quintara/domain';
import { Body, Muted, Tag } from '@/components/ui';
import { useTheme } from '@/theme';
import { brand, sceneFor } from '@quintara/design-tokens';
import { ItemImage } from '@/components/scene';

/** One experience as an editorial card: its photograph with the date plate, then the title and facts. The whole card is the touch target. */
export function ExperienceCard({ experience }: { experience: Experience }) {
  const router = useRouter();
  const { color, space, displayFont } = useTheme();
  // Guests and visitors are not sent dates or seat counts.
  const when = experience.startsAt ? formatDateTime(experience.startsAt, experience.timezone) : null;
  const seatsLeft = experience.capacity === null ? null : experience.capacity - (experience.seatsTaken ?? 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${experience.title}, ${when ? `${when.long}, ` : ''}${experience.area}`}
      onPress={() => router.push({ pathname: '/experience/[id]', params: { id: experience.id } })}
      style={({ pressed }) => ({ gap: space.sm, paddingBottom: space.md, opacity: pressed ? 0.8 : 1 })}
    >
      <View style={{ borderRadius: 14, overflow: 'hidden', aspectRatio: 4 / 3, backgroundColor: '#1a1c1e' }}>
        <ItemImage photos={experience.photos} scene={sceneFor(`${experience.title} ${experience.category}`, experience.id)} style={{ width: '100%', height: '100%' }} />
        <View style={{ position: 'absolute', left: 12, bottom: 12, minWidth: 52, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 10, backgroundColor: 'rgba(10,11,12,0.74)', alignItems: 'center' }}>
          {when ? <Text style={{ color: brand.ivory, fontFamily: displayFont, fontSize: 26, lineHeight: 28 }}>{when.day}</Text> : <Text style={{ color: brand.ivory, fontSize: 11 }}>Date</Text>}
          <Text style={{ color: brand.champagne, fontSize: 11, letterSpacing: 1 }}>{when ? when.month : 'members'}</Text>
        </View>
      </View>
      <View style={{ gap: space.xs }}>
        <Text style={{ color: color.ink, fontFamily: displayFont, fontSize: 24, lineHeight: 28 }}>{experience.title}</Text>
        <Muted>{experience.summary}</Muted>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
          <Tag label={experience.category} />
          {experience.admission !== 'open' ? <Tag tone="accent" label={ADMISSION_LABEL[experience.admission]} /> : null}
        </View>
        <Body style={{ fontSize: 14 }}>{experience.area}{when ? `, ${when.time}` : ''}.{seatsLeft === null ? ' Date and seats for members.' : seatsLeft > 0 ? ` ${seatsLeft} seats left.` : ' Waitlist open.'}</Body>
      </View>
    </Pressable>
  );
}
