import { redirect } from 'next/navigation';
import { getServerBasePath } from '@/utils/getServerHeader';

export default async function LegacyChat() {
  redirect(`${await getServerBasePath()}/node`);
}
