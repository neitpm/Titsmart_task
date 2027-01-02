import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { api } from '../services/apiSupabase';
import { CheckInInput, useDataStore } from '../services/dataStore';
import { CheckInPoint } from '../types';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSubmit: (input: CheckInInput) => Promise<void>;
}

const distanceMeters = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const a =
    Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

const formatDistance = (m: number) => (m < 1000 ? `${m}m` : `${(m / 1000).toFixed(1)}km`);

/** Chấm công vào: chọn dự án + vị trí (chính / trạm). Tọa độ chỉ lấy từ GPS của điện thoại. */
export const CheckInModal: React.FC<Props> = ({ visible, onClose, onSubmit }) => {
  const projects = useDataStore(state => state.projects);
  const fetchProjects = useDataStore(state => state.fetchProjects);

  const [projectId, setProjectId] = useState('');
  const [points, setPoints] = useState<CheckInPoint[]>([]);
  const [pickedStationId, setPickedStationId] = useState<string | null>(null); // null = tự chọn điểm gần nhất
  const [gps, setGps] = useState<{ lat: number; lng: number; accuracy: number | null } | null>(null);
  const [message, setMessage] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const scanGps = useCallback(async () => {
    setIsLocating(true);
    setGps(null);
    setMessage('');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setMessage('Ứng dụng chưa được cấp quyền vị trí. Vui lòng cho phép trong Cài đặt điện thoại.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
    } catch {
      setMessage('Không lấy được vị trí GPS. Hãy bật định vị và thử lại.');
    } finally {
      setIsLocating(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    setProjectId('');
    if (projects.length === 0) fetchProjects();
    scanGps();
  }, [visible]);

  useEffect(() => {
    setPoints([]);
    setPickedStationId(null);
    if (!projectId) return;
    let isStale = false;
    api.attendance
      .getCheckInPoints(projectId)
      .then(list => { if (!isStale) setPoints(list); })
      .catch(() => { if (!isStale) setMessage('Không tải được danh sách vị trí chấm công của dự án.'); });
    return () => { isStale = true; };
  }, [projectId]);

  const measured = useMemo(
    () => points.map(p => {
      const distance = gps && p.lat !== undefined && p.lng !== undefined
        ? distanceMeters(gps.lat, gps.lng, p.lat, p.lng)
        : undefined;
      return { ...p, distance, isWithin: distance === undefined || distance <= p.radiusM };
    }),
    [points, gps]
  );
  const selected =
    measured.find(p => p.stationId === pickedStationId) ||
    [...measured].sort((a, b) =>
      Number(b.isWithin) - Number(a.isWithin) || (a.distance ?? Infinity) - (b.distance ?? Infinity)
    )[0];

  const handleSubmit = async () => {
    const project = projects.find(p => p.id === projectId);
    if (!project || !selected || !gps) return;
    setIsSubmitting(true);
    try {
      await onSubmit({
        projectId: project.id,
        projectName: project.name,
        stationId: selected.stationId || undefined,
        stationName: selected.stationId ? selected.name : undefined,
        workLocationType: 'field',
        notes: 'Check-in qua ứng dụng mobile',
        checkInLat: gps.lat,
        checkInLng: gps.lng,
        checkInAccuracyMeters: gps.accuracy !== null ? Math.round(gps.accuracy) : undefined,
        checkInDistanceMeters: selected.distance,
        checkInWithinRadius: selected.distance !== undefined ? selected.isWithin : undefined,
      });
      onClose();
      Alert.alert('Thành công', 'Đã ghi nhận Check-in thành công!');
    } catch (e: any) {
      Alert.alert('Lỗi', e.message || 'Không thể check-in');
    } finally {
      setIsSubmitting(false);
    }
  };

  const canSubmit = Boolean(projectId && selected && gps) && !isSubmitting;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Chấm công vào</Text>

          <ScrollView style={styles.body}>
            <Text style={styles.label}>Dự án / Công trình</Text>
            {projects.filter(p => !projectId || p.id === projectId).map(p => (
              <TouchableOpacity
                key={p.id}
                style={[styles.option, p.id === projectId && styles.optionActive]}
                onPress={() => setProjectId(p.id === projectId ? '' : p.id)}
              >
                <Text style={styles.optionText}>{p.name}</Text>
                {p.id === projectId && <Text style={styles.optionHint}>Chạm để đổi dự án</Text>}
              </TouchableOpacity>
            ))}

            {measured.length > 0 && <Text style={styles.label}>Vị trí chấm công</Text>}
            {measured.map(p => (
              <TouchableOpacity
                key={p.stationId || 'center'}
                style={[styles.option, p.stationId === selected?.stationId && styles.optionActive]}
                onPress={() => setPickedStationId(p.stationId)}
              >
                <Text style={styles.optionText}>{p.name}</Text>
                {p.distance !== undefined && (
                  <Text style={[styles.optionHint, !p.isWithin && styles.outside]}>
                    Cách {formatDistance(p.distance)} / bán kính {p.radiusM}m{p.isWithin ? '' : ' · Ngoài bán kính'}
                  </Text>
                )}
              </TouchableOpacity>
            ))}

            <View style={styles.gpsRow}>
              {isLocating ? (
                <ActivityIndicator color="#00236f" />
              ) : (
                <Text style={styles.gpsText}>
                  {gps
                    ? `GPS: ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}${gps.accuracy !== null ? ` (±${Math.round(gps.accuracy)}m)` : ''}`
                    : 'Chưa có vị trí GPS'}
                </Text>
              )}
              <TouchableOpacity onPress={scanGps} disabled={isLocating}>
                <Text style={styles.link}>Lấy lại vị trí</Text>
              </TouchableOpacity>
            </View>
            {message ? <Text style={styles.outside}>{message}</Text> : null}
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={isSubmitting}>
              <Text style={styles.cancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.submitBtn, !canSubmit && { opacity: 0.5 }]} onPress={handleSubmit} disabled={!canSubmit}>
              <Text style={styles.submitText}>{isSubmitting ? 'ĐANG XỬ LÝ...' : 'CHECK IN'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.4)' },
  sheet: { maxHeight: '85%', backgroundColor: '#ffffff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16 },
  title: { fontSize: 18, fontWeight: 'bold', color: '#0f172a' },
  body: { marginVertical: 12 },
  label: { fontSize: 12, fontWeight: 'bold', color: '#334155', marginTop: 8, marginBottom: 6 },
  option: { padding: 12, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, marginBottom: 6 },
  optionActive: { borderColor: '#00236f', backgroundColor: '#eff6ff' },
  optionText: { fontSize: 14, color: '#0f172a', fontWeight: '600' },
  optionHint: { fontSize: 12, color: '#64748b', marginTop: 2 },
  outside: { fontSize: 12, color: '#dc2626' },
  gpsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 10 },
  gpsText: { fontSize: 12, color: '#334155' },
  link: { fontSize: 12, fontWeight: 'bold', color: '#00236f' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  cancelBtn: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 8, backgroundColor: '#f1f5f9' },
  cancelText: { color: '#334155', fontWeight: 'bold' },
  submitBtn: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 8, backgroundColor: '#00236f' },
  submitText: { color: '#ffffff', fontWeight: 'bold' },
});
