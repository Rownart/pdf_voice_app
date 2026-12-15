import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Speech from 'expo-speech';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { RATES } from './src/config';
import { PdfExtractor, PdfExtractorHandle } from './src/PdfExtractor';
import { PasswordRequest, useReader } from './src/useReader';

const ACCENT = '#2b5b84';

export default function App() {
  return (
    <SafeAreaProvider>
      <Screen />
    </SafeAreaProvider>
  );
}

function Screen() {
  const extractor = useRef<PdfExtractorHandle>(null);
  const r = useReader(extractor);

  const hasBook = r.paragraphs.length > 0;
  const current = hasBook ? r.paragraphs[r.index] : undefined;
  const playing = r.playState === 'playing';
  const paused = r.playState === 'paused';
  const active = playing || paused;

  let title = 'Paragraphe en cours';
  if (current) {
    const pages =
      current.startPage === current.endPage
        ? `Page ${current.startPage}`
        : `Pages ${current.startPage}-${current.endPage}`;
    title = `Paragraphe ${r.index + 1}/${r.paragraphs.length} — ${pages}`;
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar style="dark" />
      <PdfExtractor
        ref={extractor}
        onProgress={(page, total) => r.setStatus(`Extraction : page ${page}/${total}`)}
      />

      <Text style={styles.appTitle}>Liseuse Vocale PDF</Text>

      <Card title="Livre PDF">
        <View style={styles.row}>
          <Button label="📂 Ouvrir un PDF" onPress={r.openBook} disabled={r.busy || active} />
          <Text style={styles.label}>Page départ :</Text>
          <TextInput
            style={styles.input}
            value={r.startPageText}
            onChangeText={(t) => r.setStartPageText(t.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            maxLength={4}
            editable={!r.busy}
          />
        </View>
        <View style={styles.row}>
          {r.busy && <ActivityIndicator color={ACCENT} style={styles.spinner} />}
          <Text style={styles.fileLabel} numberOfLines={2}>
            {r.bookName ? `${r.bookName} (${r.paragraphs.length} paragraphes)` : 'Aucun livre chargé'}
          </Text>
        </View>
      </Card>

      <Card title="Réglages vocaux">
        <Text style={styles.label}>Voix :</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips}>
          <Chip label="Par défaut" selected={!r.voiceId} onPress={() => r.setVoiceId(undefined)} />
          {r.voices.map((v) => (
            <Chip
              key={v.identifier}
              label={`${v.name}${v.quality === Speech.VoiceQuality.Enhanced ? ' ★' : ''}`}
              selected={r.voiceId === v.identifier}
              onPress={() => r.setVoiceId(v.identifier)}
            />
          ))}
        </ScrollView>
        <Text style={styles.label}>Vitesse :</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips}>
          {RATES.map((rate) => (
            <Chip
              key={rate}
              label={rate}
              selected={r.rateLabel === rate}
              onPress={() => r.setRateLabel(rate)}
            />
          ))}
        </ScrollView>
      </Card>

      <View style={[styles.card, styles.readingCard]}>
        <Text style={styles.cardTitle}>{title}</Text>
        <ScrollView>
          <Text style={styles.paragraph}>{current ? current.text : ''}</Text>
        </ScrollView>
      </View>

      <View style={styles.controls}>
        <Button label="⏮ Préc." onPress={r.previous} disabled={!hasBook || r.index <= 0} />
        <Button label="▶ Lire" onPress={r.play} disabled={!hasBook || active || r.busy} />
        <Button
          label={paused ? '▶ Reprendre' : '⏸ Pause'}
          onPress={r.togglePause}
          disabled={!active}
        />
        <Button label="⏹ Arrêter" onPress={r.stop} disabled={!active} />
        <Button
          label="⏭ Suiv."
          onPress={r.next}
          disabled={!hasBook || r.index >= r.paragraphs.length - 1}
        />
      </View>
      <Text style={styles.status}>{r.status}</Text>

      <PasswordModal request={r.passwordRequest} />
    </SafeAreaView>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Button({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
      ]}
    >
      <Text style={[styles.buttonText, disabled && styles.buttonTextDisabled]}>{label}</Text>
    </Pressable>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, selected && styles.chipSelected]}>
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function PasswordModal({ request }: { request: PasswordRequest | null }) {
  const [value, setValue] = useState('');
  const close = (password: string | null) => {
    setValue('');
    request?.resolve(password);
  };
  return (
    <Modal visible={request !== null} transparent animationType="fade" onRequestClose={() => close(null)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalBox}>
          <Text style={styles.cardTitle}>PDF protégé</Text>
          <Text style={styles.label}>
            {request?.retry ? 'Mot de passe incorrect. Réessayez :' : 'Entrez le mot de passe du PDF :'}
          </Text>
          <TextInput
            style={[styles.input, styles.passwordInput]}
            value={value}
            onChangeText={setValue}
            secureTextEntry
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => close(value)}
          />
          <View style={styles.row}>
            <Button label="Annuler" onPress={() => close(null)} />
            <Button label="Valider" onPress={() => close(value)} disabled={!value} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#ffffff', paddingHorizontal: 14, paddingVertical: 8 },
  appTitle: { fontSize: 20, fontWeight: '700', color: '#222', marginBottom: 8 },
  card: {
    borderWidth: 1,
    borderColor: '#d5d5d5',
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
    backgroundColor: '#ffffff',
  },
  readingCard: { flex: 1, backgroundColor: '#fafafa' },
  cardTitle: { fontSize: 13, fontWeight: '600', color: '#555', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  label: { color: '#333', fontSize: 14 },
  input: {
    borderWidth: 1,
    borderColor: '#bbb',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 56,
    fontSize: 15,
    color: '#111',
  },
  passwordInput: { marginVertical: 10, alignSelf: 'stretch' },
  fileLabel: { flex: 1, color: '#555', fontSize: 13, marginTop: 6 },
  spinner: { marginRight: 4 },
  chips: { marginVertical: 6, flexGrow: 0 },
  chip: {
    borderWidth: 1,
    borderColor: '#bbb',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
  },
  chipSelected: { backgroundColor: ACCENT, borderColor: ACCENT },
  chipText: { color: '#333', fontSize: 13 },
  chipTextSelected: { color: '#fff' },
  paragraph: {
    fontSize: 17,
    lineHeight: 26,
    color: '#111',
    fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }),
  },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  button: {
    backgroundColor: '#e8eef4',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  buttonPressed: { backgroundColor: '#d3dfeb' },
  buttonDisabled: { backgroundColor: '#f0f0f0' },
  buttonText: { color: ACCENT, fontSize: 14, fontWeight: '600' },
  buttonTextDisabled: { color: '#aaa' },
  status: { color: ACCENT, fontSize: 13, marginBottom: 4 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 24,
  },
  modalBox: { backgroundColor: '#fff', borderRadius: 10, padding: 16 },
});
