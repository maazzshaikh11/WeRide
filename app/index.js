import 'react-native-get-random-values';
// Must stay here (before all other app/library imports): registers LogBox
// ignores before third-party modules evaluate (see src/logBoxConfig.ts).
import './src/logBoxConfig';
import { AppRegistry } from 'react-native';
import { name as appName } from './app.json';
import SecureRoot from './src/SecureRoot';
import { applyTextPolicy } from './src/theme/textPolicy';

applyTextPolicy();

// SecureRoot loads the storage key from the keystore, then mounts ./src/App (see src/SecureRoot.tsx).
AppRegistry.registerComponent(appName, () => SecureRoot);
