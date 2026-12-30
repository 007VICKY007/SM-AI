import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function AgentsRedirectPage() {
  redirect('/ai-command-center');
}
