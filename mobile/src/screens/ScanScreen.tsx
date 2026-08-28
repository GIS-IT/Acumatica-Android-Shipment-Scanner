import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Vibration,
} from 'react-native';
import { ScanInputs, VerifyOutcome, ScanLogEntry } from '../types';
import { buildMatched, shipmentDisplay, verifyScan } from '../verify/verify';
import { AcumaticaODataClient } from '../api/odataClient';
import { postScanLog } from '../api/logClient';
import { StoredSettings } from '../storage';
import { playScanSound } from '../sound';
import { Card, ConnectionPill, PrimaryButton, ResultMark } from '../components/ui';
import { colors, radius, sp, s as base, type } from '../theme';

/** Vibration can throw if the VIBRATE permission is missing; never let it crash the scan flow. */
function vibrate(pattern: number[]): void {
  try {
    Vibration.vibrate(pattern);
  } catch {
    // ignore
  }
}

interface Props {
  settings: StoredSettings | null;
  username: string;
  onSignOut: () => void;
  onOpenConfig: () => void;
}

type Phase = 'idle' | 'busy' | 'done';

const inputProps = {
  autoCapitalize: 'characters' as const,
  autoCorrect: false,
  spellCheck: false,
};

const STEPS = ['Shipment', 'Location', 'Inventory'];

export default function ScanScreen({ settings, username, onSignOut, onOpenConfig }: Props) {
  const [shipmentNbr, setShipmentNbr] = useState('');
  const [locationId, setLocationId] = useState('');
  const [inventoryId, setInventoryId] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [outcome, setOutcome] = useState<VerifyOutcome | null>(null);
  const [logNote, setLogNote] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);

  const shipmentRef = useRef<ComponentRef<typeof TextInput>>(null);
  const locationRef = useRef<ComponentRef<typeof TextInput>>(null);
  const inventoryRef = useRef<ComponentRef<typeof TextInput>>(null);
  const busyRef = useRef(false);

  const configured =
    !!settings &&
    !!settings.acumaticaBase &&
    !!settings.odataEndpoint &&
    !!settings.clientId &&
    !!settings.clientSecret &&
    !!settings.username &&
    !!settings.password;

  const values = [shipmentNbr.trim(), locationId.trim(), inventoryId.trim()];
  const filledCount = values.filter(Boolean).length;
  const isFilled = filledCount === 3;

  const clearAndRefocus = useCallback(() => {
    setShipmentNbr('');
    setLocationId('');
    setInventoryId('');
    setOutcome(null);
    setLogNote(null);
    setPhase('idle');
    shipmentRef.current?.focus();
  }, []);

  const runVerification = useCallback(
    async (inputs: ScanInputs) => {
      if (!settings || busyRef.current) return;
      busyRef.current = true;
      setPhase('busy');
      setOutcome(null);
      setLogNote(null);
      Keyboard.dismiss();

      const client = new AcumaticaODataClient({
        baseUrl: settings.acumaticaBase,
        odataEndpoint: settings.odataEndpoint,
        clientId: settings.clientId,
        clientSecret: settings.clientSecret,
        scope: settings.scope,
        username: settings.username,
        password: settings.password,
      });

      const result = await verifyScan(inputs, client);
      busyRef.current = false;
      setOutcome(result);
      setPhase('done');

      if (result.status === 'success') {
        vibrate([0, 120]);
      } else {
        vibrate([0, 300, 120, 300, 120, 300]);
      }

      if (settings.soundEnabled !== false) {
        playScanSound(result.status === 'success');
      }

      // Fire-and-forget logging; never block the operator.
      const entry: ScanLogEntry = {
        shipmentNbr: inputs.shipmentNbr,
        locationId: inputs.locationId,
        inventoryId: inputs.inventoryId,
        result: result.status === 'success' ? 'success' : 'failure',
        failureReason: result.status === 'success' ? null : result.reason,
        matched: result.status === 'success' ? buildMatched(inputs, result.shipment, result.detail) : null,
        details: {
          device: settings.deviceName,
          checks: result.checks,
          durationMs: result.durationMs,
          errorKind: result.status,
        },
        deviceId: settings.deviceId,
        deviceName: settings.deviceName,
        username,
        durationMs: result.durationMs,
        ts: Date.now(),
      };
      if (settings.serverUrl) {
        setLogging(true);
        const log = await postScanLog(settings.serverUrl, settings.writeToken, entry);
        setLogging(false);
        setLogNote(log.ok ? 'Recorded to admin log' : `Log not saved: ${log.error}`);
      } else {
        setLogNote('Logging server not configured');
      }
    },
    [settings, username],
  );

  // Auto-verify once the third scan completes; auto-clear after a few seconds.
  useEffect(() => {
    if (phase === 'done' && outcome) {
      const t = setTimeout(() => clearAndRefocus(), 8000);
      return () => clearTimeout(t);
    }
  }, [phase, outcome, clearAndRefocus]);

  // Ensure the Shipment field holds focus on mount (autoFocus can be flaky on
  // some devices). Keeping a text input focused means a keyboard-wedge
  // scanner's keystrokes + trailing Enter always land in a field instead of
  // activating a focusable button (e.g. "Sign out") which would log the user
  // out. ScanScreen remounts when the user switches tabs, so this also covers
  // returning from Config.
  useEffect(() => {
    const t = setTimeout(() => shipmentRef.current?.focus(), 150);
    return () => clearTimeout(t);
  }, []);

  // Dedupe: a scanner's Enter can fire BOTH onKeyPress and onSubmitEditing for
  // the same keystroke; only advance once per Enter.
  const lastEnterRef = useRef(0);

  const handleSubmit = (field: 'shipment' | 'location' | 'inventory') => {
    const now = Date.now();
    if (now - lastEnterRef.current < 250) return;
    lastEnterRef.current = now;

    if (field === 'shipment') locationRef.current?.focus();
    else if (field === 'location') inventoryRef.current?.focus();
    else inventoryRef.current?.blur();

    if (isFilled) {
      void runVerification({ shipmentNbr, locationId, inventoryId });
    }
  };

  // Hardware keyboard (keyboard-wedge scanner) Enter detection — the reliable
  // way to auto-advance when the field wasn't focused/tapped first. onSubmitEditing
  // alone is unreliable for hardware Enter on Android.
  const onKeyPress =
    (field: 'shipment' | 'location' | 'inventory') =>
    (e: { nativeEvent: { key: string } }) => {
      if (e.nativeEvent.key === 'Enter') {
        handleSubmit(field);
      }
    };

  const isMatch = outcome?.status === 'success';

  return (
    <View style={base.screen}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[type.title, { color: colors.text }]}>GIS Scan Matcher</Text>
            <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>
              Signed in as {username}
              {settings?.deviceName ? ` · ${settings.deviceName}` : ''}
            </Text>
          </View>
          <View style={styles.headerRight}>
            <ConnectionPill
              connected={configured}
              label={configured ? 'Ready' : 'Setup needed'}
            />
            <TouchableOpacity
              onPress={onSignOut}
              focusable={false}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={[type.caption, { color: colors.textMuted, marginTop: 6, fontWeight: '600' }]}>
                Sign out
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {!configured ? (
          <Card style={styles.setupCard}>
            <Text style={[type.heading, { color: colors.text, textAlign: 'center' }]}>
              Connection not configured
            </Text>
            <Text style={[type.body, { color: colors.textDim, textAlign: 'center', marginTop: sp.sm, lineHeight: 21 }]}>
              Add your Acumatica OAuth and logging server details before scanning.
            </Text>
            <PrimaryButton
              title="Open Config"
              onPress={onOpenConfig}
              style={{ marginTop: sp.xl, alignSelf: 'stretch' }}
            />
          </Card>
        ) : (
          <>
            {/* Scan card */}
            <Card>
              <Text style={[type.heading, { color: colors.text }]}>Verify shipment</Text>
              <Text style={[type.caption, { color: colors.textMuted, marginTop: 3, marginBottom: sp.xl }]}>
                Scan each barcode in order — the app auto-advances between fields.
              </Text>

              {/* Step progress */}
              <View style={styles.stepper}>
                {STEPS.map((label, i) => {
                  const done = i < filledCount;
                  const active = i === filledCount;
                  return (
                    <React.Fragment key={label}>
                      {i > 0 && <View style={[styles.stepperLine, done && styles.stepperLineDone]} />}
                      <View style={styles.stepItem}>
                        <View
                          style={[
                            styles.stepDot,
                            done && styles.stepDotDone,
                            active && styles.stepDotActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.stepDotText,
                              (done || active) && { color: done ? colors.onAccent : colors.accent },
                            ]}
                          >
                            {done ? '✓' : i + 1}
                          </Text>
                        </View>
                        <Text
                          style={[
                            type.micro,
                            { marginTop: 6, color: colors.textMuted },
                            (done || active) && { color: done ? colors.success : colors.accent },
                          ]}
                        >
                          {label}
                        </Text>
                      </View>
                    </React.Fragment>
                  );
                })}
              </View>

              <View style={{ height: sp.xl }} />

              <Text style={[type.label, { color: colors.textDim, marginBottom: 6 }]}>1 · Shipment Nbr</Text>
              <TextInput
                ref={shipmentRef}
                style={styles.input}
                value={shipmentNbr}
                onChangeText={setShipmentNbr}
                onKeyPress={onKeyPress('shipment')}
                onSubmitEditing={() => handleSubmit('shipment')}
                returnKeyType="next"
                blurOnSubmit={false}
                autoFocus
                placeholder="e.g. 0072272"
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                {...inputProps}
              />

              <Text style={[type.label, { color: colors.textDim, marginBottom: 6, marginTop: sp.md }]}>2 · Location ID</Text>
              <TextInput
                ref={locationRef}
                style={styles.input}
                value={locationId}
                onChangeText={setLocationId}
                onKeyPress={onKeyPress('location')}
                onSubmitEditing={() => handleSubmit('location')}
                returnKeyType="next"
                blurOnSubmit={false}
                placeholder="e.g. R2-135A"
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                {...inputProps}
              />

              <Text style={[type.label, { color: colors.textDim, marginBottom: 6, marginTop: sp.md }]}>3 · Inventory ID</Text>
              <TextInput
                ref={inventoryRef}
                style={styles.input}
                value={inventoryId}
                onChangeText={setInventoryId}
                onKeyPress={onKeyPress('inventory')}
                onSubmitEditing={() => handleSubmit('inventory')}
                returnKeyType="done"
                placeholder="e.g. PAC40225"
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                {...inputProps}
              />
            </Card>

            <PrimaryButton
              title={phase === 'busy' ? 'Verifying…' : 'Verify against Acumatica'}
              onPress={() => runVerification({ shipmentNbr, locationId, inventoryId })}
              disabled={!isFilled}
              busy={phase === 'busy'}
              style={styles.verifyBtn}
            />

            {/* Result */}
            {phase === 'done' && outcome && (
              <View
                style={[
                  styles.resultCard,
                  isMatch ? styles.resultOk : styles.resultBad,
                ]}
              >
                <View style={styles.resultTop}>
                  <ResultMark ok={isMatch} />
                  <View style={{ flex: 1, marginLeft: sp.md }}>
                    <Text style={[type.title, { color: colors.text }]}>
                      {isMatch ? 'Match verified' : 'Mismatch'}
                    </Text>
                    <Text
                      style={[
                        type.caption,
                        { marginTop: 2, color: isMatch ? colors.success : colors.danger, fontWeight: '700' },
                      ]}
                    >
                      {isMatch ? 'All three values confirmed in Acumatica' : 'Values did not match'}
                    </Text>
                  </View>
                </View>
                <View style={styles.resultDivider} />
                <Text style={[type.body, { color: colors.text, lineHeight: 21 }]}>{outcome.reason}</Text>
                {outcome.shipment && (
                  <Text style={[type.caption, { color: colors.textMuted, marginTop: sp.sm }]}>
                    {shipmentDisplay(outcome.shipment)}
                  </Text>
                )}
                <View style={styles.resultFoot}>
                  {logging ? (
                    <Text style={[type.caption, { color: colors.textMuted }]}>Recording…</Text>
                  ) : logNote ? (
                    <Text style={[type.caption, { color: logNote.startsWith('Log not saved') ? colors.warning : colors.success }]}>
                      {logNote}
                    </Text>
                  ) : null}
                  <Text style={[type.caption, { color: colors.textMuted }]}>{outcome.durationMs} ms</Text>
                </View>
              </View>
            )}

            <Text style={[type.caption, styles.footer, { color: colors.textMuted }]}>
              Matching tolerates case and leading zeros on shipment numbers.
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: sp.lg, paddingBottom: sp.xxxl },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginTop: sp.sm,
    marginBottom: sp.xl,
  },
  headerRight: { alignItems: 'flex-end' },
  setupCard: { alignItems: 'center', paddingVertical: sp.xxxl },
  stepper: { flexDirection: 'row', alignItems: 'flex-start' },
  stepperLine: {
    flex: 1,
    height: 2,
    backgroundColor: colors.borderStrong,
    marginTop: 14,
    marginHorizontal: sp.sm,
  },
  stepperLineDone: { backgroundColor: colors.success },
  stepItem: { alignItems: 'center' },
  stepDot: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotDone: { backgroundColor: colors.success, borderColor: colors.success },
  stepDotActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  stepDotText: { color: colors.textMuted, fontSize: 13, fontWeight: '800' },
  input: {
    backgroundColor: colors.surfaceHigh,
    borderColor: colors.borderStrong,
    borderWidth: 1.5,
    borderRadius: radius.md,
    color: colors.text,
    fontSize: 18,
    fontWeight: '600',
    fontFamily: 'monospace',
    letterSpacing: 0.5,
    paddingHorizontal: sp.md,
    paddingVertical: 12,
  },
  verifyBtn: { marginTop: sp.xl },
  resultCard: {
    marginTop: sp.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: sp.lg,
  },
  resultOk: { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
  resultBad: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
  resultTop: { flexDirection: 'row', alignItems: 'center' },
  resultDivider: {
    height: 1,
    backgroundColor: 'rgba(148,163,184,0.18)',
    marginVertical: sp.md,
  },
  resultFoot: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: sp.md,
  },
  footer: { textAlign: 'center', marginTop: sp.xxl, paddingHorizontal: sp.lg, lineHeight: 17 },
});