import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatDesktopName } from '../desktops/format';
import type { DesktopEntry } from '../desktops/store';
import { useI18n } from '../i18n';
import { useTokens } from '../theme';
import { ChoiceRow, Notice, PrimaryButton, SecondaryButton, space, typography } from '../ui';

type Props = {
  // Texto CIALAIQ1. tirado do link /b. A tela nunca o mostra; ele só segue
  // depois do Continuar, pela mesma intenção `broto-qr` do leitor interno.
  payload: string | null;
  desktops: readonly DesktopEntry[];
  // Computador sugerido: o que está em uso.
  suggestedId: string | null;
  onCancel: () => void;
  onConfirm: (desktop: DesktopEntry, payload: string) => void;
};

// Confirmação de Ligar um Broto quando o QR chegou por link. Como no leitor
// interno, a pessoa escolhe o computador que vai controlar o Broto; daí em
// diante a página do computador segue com a biometria, os quatro números e a
// confirmação de sempre. Um link nunca liga um Broto sozinho.
export function BrotoLink({ payload, desktops, suggestedId, onCancel, onConfirm }: Props) {
  const { colors } = useTokens();
  return (
    <Modal animationType="slide" onRequestClose={onCancel} presentationStyle="fullScreen" statusBarTranslucent visible={payload !== null}>
      <View style={[styles.fill, { backgroundColor: colors.background }]}>
        {payload !== null ? (
          <Confirm desktops={desktops} onCancel={onCancel} onConfirm={desktop => onConfirm(desktop, payload)} suggestedId={suggestedId} />
        ) : null}
      </View>
    </Modal>
  );
}

function Confirm({ desktops, suggestedId, onCancel, onConfirm }: Omit<Props, 'payload' | 'onConfirm'> & {
  onConfirm: (desktop: DesktopEntry) => void;
}) {
  const { colors } = useTokens();
  const { t } = useI18n();
  const [chosenId, setChosenId] = useState(() =>
    desktops.some(desktop => desktop.id === suggestedId) ? suggestedId : desktops[0]?.id ?? null);
  const chosen = desktops.find(desktop => desktop.id === chosenId) ?? null;

  return (
    <SafeAreaView style={styles.fill}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[typography.largeTitle, { color: colors.text }]}>{t('mobile.link.brotoTitle')}</Text>
        <View style={styles.notice}>
          <Notice detail={t('mobile.link.brotoDetail')} icon="circle-alert" title={t('mobile.link.title')} tone="warning" />
        </View>
        {chosen ? (
          <>
            {desktops.length > 1 ? (
              <View accessibilityRole="radiogroup" style={styles.choices}>
                <Text style={[typography.footnote, styles.label, { color: colors.textSecondary }]}>{t('mobile.link.brotoChoose')}</Text>
                {desktops.map(desktop => (
                  <ChoiceRow key={desktop.id} accessibilityRole="radio" checked={desktop.id === chosen.id} icon="laptop"
                    onPress={() => setChosenId(desktop.id)} selected={desktop.id === chosen.id} title={formatDesktopName(desktop.name)} />
                ))}
              </View>
            ) : null}
            <Text style={[typography.callout, styles.strong, { color: colors.text }]}>
              {t('mobile.brotoScan.computer', { name: formatDesktopName(chosen.name) })}
            </Text>
            <PrimaryButton label={t('mobile.link.continue')} onPress={() => onConfirm(chosen)} size="lg" style={styles.primary} />
            <SecondaryButton label={t('mobile.common.cancel')} onPress={onCancel} variant="link" />
          </>
        ) : (
          <>
            <Text style={[typography.body, styles.strong, { color: colors.text }]}>{t('mobile.link.noComputer')}</Text>
            <PrimaryButton label={t('mobile.common.close')} onPress={onCancel} size="lg" style={styles.primary} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: space.xl, gap: space.xs },
  notice: { marginTop: space.sm },
  choices: { marginTop: space.md, gap: space.xs },
  label: { fontWeight: '600' },
  strong: { fontWeight: '600', marginTop: space.md },
  primary: { marginTop: space.lg }
});
