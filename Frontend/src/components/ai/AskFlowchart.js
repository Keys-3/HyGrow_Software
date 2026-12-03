import { Fragment, useId, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Marker, Path, Rect, Text as SvgText } from 'react-native-svg';
import { borderRadius, spacing, typography, useThemeColors } from '../../theme/theme';

const nodePattern = /^([A-Za-z][\w-]{0,15})(?:\[([^\[\]<>{}`]{1,70})\])?$/;

function parseFlowchart(source) {
  const [header, ...lines] = source.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!/^(?:flowchart|graph) (?:TD|TB|LR)$/i.test(header) || !lines.length || lines.length > 10) return null;
  const nodes = new Map();
  const edges = [];
  for (const line of lines) {
    const parts = line.split(/\s*-->\s*/);
    if (parts.length !== 2) return null;
    const [from, to] = parts.map(part => part.match(nodePattern));
    if (!from || !to || from[1] === to[1]) return null;
    for (const [, id, label] of [from, to]) {
      nodes.set(id, label?.replace(/^"|"$/g, '') || nodes.get(id) || id);
    }
    edges.push([from[1], to[1]]);
  }
  if (nodes.size > 8) return null;
  const rows = [];
  const seen = new Set();
  const incoming = new Set(edges.map(([, to]) => to));
  let next = [...nodes.keys()].filter(id => !incoming.has(id));
  while (seen.size < nodes.size) {
    if (!next.length) next = [[...nodes.keys()].find(id => !seen.has(id))];
    const layer = [...new Set(next)].filter(id => !seen.has(id));
    for (let i = 0; i < layer.length; i += 2) rows.push(layer.slice(i, i + 2));
    layer.forEach(id => seen.add(id));
    next = edges.flatMap(([from, to]) => layer.includes(from) && !seen.has(to) ? [to] : []);
  }
  return { rows, nodes, edges };
}

function wrapLabel(label, limit) {
  const parts = label.match(new RegExp('.{1,' + limit + '}(?:\\s|$)|.{1,' + limit + '}', 'g')) ?? [label];
  return parts.map(part => part.trim());
}

export function AskFlowchart({ source }) {
  const theme = useThemeColors();
  const [width, setWidth] = useState(0);
  const marker = 'ask-arrow-' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const chart = useMemo(() => parseFlowchart(source), [source]);
  if (!chart) return <Text style={[styles.fallback, { color: theme.textSecondary }]}>This flowchart could not be displayed.</Text>;

  const margin = 18;
  const gap = 12;
  const nodeHeight = 58;
  const rowGap = 29;
  const height = chart.rows.length * (nodeHeight + rowGap) - rowGap + 24;
  const positions = new Map();
  chart.rows.forEach((ids, row) => {
    const nodeWidth = Math.min(226, Math.floor((width - margin * 2 - gap * (ids.length - 1)) / ids.length));
    const left = (width - nodeWidth * ids.length - gap * (ids.length - 1)) / 2;
    ids.forEach((id, column) => positions.set(id, { x: left + column * (nodeWidth + gap), y: 12 + row * (nodeHeight + rowGap), width: nodeWidth }));
  });
  const description = chart.edges.map(([from, to]) => chart.nodes.get(from) + ' to ' + chart.nodes.get(to)).join('. ');

  return <View style={[styles.frame, { backgroundColor: theme.background, borderColor: theme.border }]}
    testID="ask-hygrow-flowchart" accessibilityRole="image" accessibilityLabel={description}
    onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {width >= 144 && <Svg width={width} height={height} aria-hidden={true}>
      <Defs>
        <Marker id={marker} viewBox="0 0 10 10" refX={9} refY={5} markerWidth={7} markerHeight={7} orient="auto">
          <Path d="M0 0L10 5L0 10z" fill={theme.textSecondary} />
        </Marker>
      </Defs>
      {chart.edges.map(([first, second], index) => {
        const from = positions.get(first), to = positions.get(second);
        const startX = from.x + from.width / 2, endX = to.x + to.width / 2;
        const bottom = from.y + nodeHeight;
        const middle = (bottom + to.y) / 2;
        const route = to.y > from.y
          ? `M${startX} ${bottom} V${Math.min(middle, bottom + rowGap / 2)} H${endX} V${to.y}`
          : `M${from.x + from.width} ${from.y + nodeHeight / 2} H${width - 8} V${to.y + nodeHeight / 2} H${to.x + to.width}`;
        return <Path key={index} d={route} stroke={theme.textSecondary} strokeWidth={1.4}
          strokeLinejoin="round" fill="none" markerEnd={`url(#${marker})`} />;
      })}
      {[...positions.entries()].map(([id, box]) => {
        const lines = wrapLabel(chart.nodes.get(id), Math.max(8, Math.floor((box.width - 12) / 6.5)));
        const visible = lines.slice(0, 3);
        if (lines.length > 3) visible[2] += '…';
        return <Fragment key={id}>
          <Rect x={box.x} y={box.y} width={box.width} height={nodeHeight} rx={10} fill={theme.surface} stroke={theme.borderStrong} />
          {visible.map((label, i) => <SvgText key={i} x={box.x + box.width / 2} y={box.y + 33 + (i - (visible.length - 1) / 2) * 14}
            fill={theme.text} fontSize={12} fontWeight="600" textAnchor="middle">{label}</SvgText>)}
        </Fragment>;
      })}
    </Svg>}
    {width > 0 && width < 144 && <Text style={[styles.fallback, { color: theme.text }]}>{description}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: borderRadius.md, borderWidth: 1, marginVertical: spacing.sm, minHeight: 64 },
  fallback: { ...typography.bodySmall, padding: spacing.sm },
});
