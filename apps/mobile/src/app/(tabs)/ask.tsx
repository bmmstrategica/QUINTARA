import { Redirect } from 'expo-router';

/** The QÉRA tab opens the QÉRA screen over the tabs (the press is redirected in the tab layout); this covers a direct link. */
export default function AskTab() {
  return <Redirect href="/qera" />;
}
