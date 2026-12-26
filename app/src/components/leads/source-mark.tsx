import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { PLAIN_MARKS, SOURCE_MARKS } from '../../theme/source-marks.generated.ts';
import { Icon } from '../ui/icon.tsx';

export const MARK_SIZE = 22;

// A platform's mark on an app-icon tile, drawn from the shapes generated from the web's one source file (M10 S4).
// Decorative: the platform's name always sits next to it, so it is hidden from screen readers.
export function SourceMark({ source, size = MARK_SIZE }: { source: string; size?: number }) {
  const mark = SOURCE_MARKS[source];
  const plain = source === 'csv' ? PLAIN_MARKS.csv : PLAIN_MARKS.website;
  const tile = {
    width: size,
    height: size,
    borderRadius: size * 0.27,
    backgroundColor: mark?.bg ?? plain.bg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  } as const;
  if (!mark) {
    return (
      <View aria-hidden style={tile}>
        <Icon name={source === 'csv' ? 'upload' : 'globe'} size={size * 0.6} color={plain.fg} />
      </View>
    );
  }
  const inner = (size * (mark.size ?? 58)) / 100;
  return (
    <View aria-hidden style={tile}>
      <Svg
        width={inner}
        height={inner}
        viewBox={mark.box ?? `0 0 ${mark.vb ?? 24} ${mark.vb ?? 24}`}
      >
        {mark.layers ? (
          mark.layers.map((layer) => (
            <Path
              key={layer.fill}
              d={layer.d}
              fill={layer.fill}
              stroke={layer.stroke}
              strokeWidth={layer.stroke ? 0.9 : undefined}
              strokeLinejoin="round"
              transform={
                layer.dx || layer.dy ? `translate(${layer.dx ?? 0} ${layer.dy ?? 0})` : undefined
              }
            />
          ))
        ) : (
          <Path d={mark.d} fill={mark.fg} />
        )}
      </Svg>
    </View>
  );
}
