import { Alert } from 'react-native';

/** The `gone` of saveThen: a failure that comes after the sheet was closed is told with an alert (M23-07). */
export const alertGone = (title: string) => (message: string) => Alert.alert(title, message);
