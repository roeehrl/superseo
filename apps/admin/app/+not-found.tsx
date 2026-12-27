import { night } from '@superseo/ui/tokens';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

/** An address that no route has. The product's name leads back, and nothing is sent on by itself. */
export default function NotFound() {
  return (
    <View role="main" style={styles.page}>
      <Link href="/" style={styles.name}>
        SuperSEO
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: night.paper },
  name: { color: night.ink, fontSize: 20, fontWeight: '600', padding: 16 },
});
