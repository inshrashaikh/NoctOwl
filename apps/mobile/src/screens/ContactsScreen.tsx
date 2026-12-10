import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createContact,
  deleteContact,
  EmergencyContactItem,
  listContacts,
} from '../api/auth';
import {
  cacheContactsLocally,
  getCachedContactsLocally,
} from '../db/queue';
import { LIGHT_UI_THEME } from '../theme/noctowlTheme';

export function ContactsScreen(): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [contacts, setContacts] = useState<EmergencyContactItem[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relation, setRelation] = useState('');
  const [fcmToken, setFcmToken] = useState('');

  const loadContacts = useCallback(async () => {
    try {
      const data = await listContacts();
      setContacts(data);
      void cacheContactsLocally(data).catch(() => undefined);
    } catch {
      const cached = await getCachedContactsLocally().catch(() => []);
      if (cached.length > 0) {
        setContacts(cached);
      } else {
        Alert.alert('Error', 'Unable to load emergency contacts.');
      }
    }
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const handleAddContact = async (): Promise<void> => {
    if (!name.trim() || !phone.trim()) {
      Alert.alert('Required', 'Enter contact name and phone.');
      return;
    }
    try {
      const created = await createContact({
        name: name.trim(),
        phone: phone.trim(),
        ...(relation.trim() ? { relation: relation.trim() } : {}),
        ...(fcmToken.trim() ? { fcmToken: fcmToken.trim() } : {}),
      });
      const nextContacts = [...contacts, created];
      setContacts(nextContacts);
      void cacheContactsLocally(nextContacts).catch(() => undefined);
      setName('');
      setPhone('');
      setRelation('');
      setFcmToken('');
    } catch {
      Alert.alert('Error', 'Could not add emergency contact.');
    }
  };

  const handleDelete = async (id: string): Promise<void> => {
    try {
      await deleteContact(id);
      const nextContacts = contacts.filter((c) => c.id !== id);
      setContacts(nextContacts);
      void cacheContactsLocally(nextContacts).catch(() => undefined);
    } catch {
      Alert.alert('Error', 'Failed to remove contact.');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <FlatList
        data={contacts}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(24, insets.bottom + 14) },
        ]}
        ListHeaderComponent={
          <View style={styles.formCard}>
            <Text style={styles.heading}>Add Emergency Contact</Text>
            <TextInput
              style={styles.input}
              placeholder="Name"
              placeholderTextColor={LIGHT_UI_THEME.textMuted}
              value={name}
              onChangeText={setName}
            />
            <TextInput
              style={styles.input}
              placeholder="Phone (+91...)"
              placeholderTextColor={LIGHT_UI_THEME.textMuted}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />
            <TextInput
              style={styles.input}
              placeholder="Relation (optional)"
              placeholderTextColor={LIGHT_UI_THEME.textMuted}
              value={relation}
              onChangeText={setRelation}
            />
            <TextInput
              style={styles.input}
              placeholder="FCM Device Token (optional)"
              placeholderTextColor={LIGHT_UI_THEME.textMuted}
              value={fcmToken}
              onChangeText={setFcmToken}
            />
            <Pressable
              style={styles.addButton}
              onPress={() => void handleAddContact()}
            >
              <Text style={styles.addButtonText}>Add Contact</Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardInfo}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.meta}>
                {item.phone} {item.relation ? `(${item.relation})` : ''}
              </Text>
            </View>
            <Pressable
              style={styles.removeBtn}
              onPress={() => void handleDelete(item.id)}
            >
              <Text style={styles.deleteText}>Remove</Text>
            </Pressable>
          </View>
        )}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: LIGHT_UI_THEME.bgCanvas,
  },
  content: {
    padding: 16,
  },
  formCard: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  heading: {
    color: LIGHT_UI_THEME.textPrimary,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
  },
  input: {
    backgroundColor: LIGHT_UI_THEME.bgMuted,
    color: LIGHT_UI_THEME.textPrimary,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LIGHT_UI_THEME.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 46,
    marginBottom: 10,
  },
  addButton: {
    backgroundColor: LIGHT_UI_THEME.accentPrimary,
    borderRadius: 12,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
  addButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  card: {
    backgroundColor: LIGHT_UI_THEME.bgSurface,
    borderColor: LIGHT_UI_THEME.borderSubtle,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  cardInfo: {
    flex: 1,
  },
  name: {
    color: LIGHT_UI_THEME.textPrimary,
    fontWeight: '700',
    fontSize: 15,
  },
  meta: {
    color: LIGHT_UI_THEME.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  removeBtn: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  deleteText: {
    color: LIGHT_UI_THEME.accentDanger,
    fontWeight: '700',
    fontSize: 12,
  },
});
