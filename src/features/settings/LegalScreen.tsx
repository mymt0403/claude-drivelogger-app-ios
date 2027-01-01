import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useColors } from '../../common/theme';
import { Note } from '../../common/ui';
import { legalDocuments } from './legalText';
import type { LegalId } from './legalText';

export function LegalScreen({ id }: { id: LegalId }) {
  const colors = useColors();
  const { draft, sections } = legalDocuments[id];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      {draft && <Note>下書きです。公開前に内容を確定します。</Note>}
      {sections.map(([heading, body]) => (
        <View key={heading} style={styles.section}>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
            {heading}
          </Text>
          <Text selectable style={[styles.body, { color: colors.text }]}>
            {body}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 20, paddingBottom: 48 },
  section: { gap: 4 },
  heading: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 22 },
});
