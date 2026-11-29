import { redirect } from 'next/navigation';

// "Your password" moved to the account page, which every role can open (screen 50). This keeps old links working.
export default function SecurityPage() {
  redirect('/admin/account/password');
}
