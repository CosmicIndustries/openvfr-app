/**
 * Shown instead of the whole app (no map) after the app crashed on its last starts (utils/bootGuard.ts): a crash in the map
 * library at start cannot be caught, and the update that would fix it could not be fetched before the next crash. This screen
 * fetches it and restarts into it; "Start normally" tries the app again. Static theme tokens, no providers: nothing here
 * may depend on what crashed.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import * as Application from 'expo-application'
import * as Updates from 'expo-updates'
import { theme } from '../styles/theme'

type Phase = 'checking' | 'restarting' | 'none' | 'failed'

export function SafeModeScreen({ onStartNormally }: { onStartNormally: () => void }) {
  const [phase, setPhase] = useState<Phase>(Updates.isEnabled ? 'checking' : 'none')
  const running = useRef(false)

  const check = useCallback(async () => {
    if (!Updates.isEnabled || running.current) return
    running.current = true
    setPhase('checking')
    try {
      const c = await Updates.checkForUpdateAsync()
      if (c.isAvailable || c.isRollBackToEmbedded) {
        await Updates.fetchUpdateAsync()
        setPhase('restarting')
        await Updates.reloadAsync()
        return
      }
      setPhase('none')
    } catch (e) {
      console.warn('[safeMode] update check failed:', e)
      setPhase('failed')
    } finally {
      running.current = false
    }
  }, [])

  useEffect(() => { void check() }, [check])

  const build = Application.nativeBuildVersion
  return (
    <View style={styles.root}>
      <View style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">OpenVFR did not start properly</Text>
        <Text style={styles.body}>
          The app closed unexpectedly on its last starts, so the map is switched off for now. It looks for an update that fixes this.
        </Text>
        {phase === 'checking' && <View style={styles.row}><ActivityIndicator color={theme.accentBlue} /><Text style={styles.note}>  Looking for an update…</Text></View>}
        {phase === 'restarting' && <View style={styles.row}><ActivityIndicator color={theme.accentBlue} /><Text style={styles.note}>  Restarting into the update…</Text></View>}
        {phase === 'none' && <Text style={styles.note}>No update available yet.</Text>}
        {phase === 'failed' && <Text style={styles.note}>Could not look for an update. Check your internet connection.</Text>}
        {(phase === 'none' || phase === 'failed') && Updates.isEnabled && (
          <Pressable style={styles.button} onPress={() => void check()} accessibilityRole="button" accessibilityLabel="Check for update again">
            <Text style={styles.buttonText}>Check again</Text>
          </Pressable>
        )}
        <Pressable style={styles.secondary} onPress={onStartNormally} accessibilityRole="button" accessibilityLabel="Start the app normally">
          <Text style={styles.secondaryText}>Start normally</Text>
        </Pressable>
        <Text style={styles.meta}>
          Installed: {Application.nativeApplicationVersion ?? '?'}{build ? ` (build ${build})` : ''}
          {Updates.isEnabled && Updates.updateId ? ` · update ${Updates.updateId.slice(0, 8)}` : ''}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0a0e16', justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, gap: 14 },
  title: { color: theme.textPrimary, fontSize: 24, fontWeight: '700' },
  body: { color: theme.textSecondary, fontSize: 16, lineHeight: 23 },
  row: { flexDirection: 'row', alignItems: 'center' },
  note: { color: theme.textSecondary, fontSize: 14 },
  button: { backgroundColor: theme.accentBlue, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  buttonText: { color: '#0a0e16', fontSize: 16, fontWeight: '700' },
  secondary: { borderRadius: 10, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: theme.textSecondary },
  secondaryText: { color: theme.textPrimary, fontSize: 16 },
  meta: { color: theme.textSecondary, fontSize: 12, opacity: 0.7, marginTop: 8 },
})
