import { redirect } from 'next/navigation';
import { getServerBasePath } from '@/utils/getServerHeader';

export default async function LegacyFeedback() {
  redirect(`${await getServerBasePath()}/node`);
}
