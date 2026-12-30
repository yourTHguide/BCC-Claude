import { redirect } from 'next/navigation'

// The WhatsApp list became the Guests page (30 Dec 2026); old links still work.
export default function WhatsAppListPage({ searchParams }: { searchParams: { date?: string } }) {
  const d = searchParams.date
  redirect(`/dashboard/guests${d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `?date=${d}` : ''}`)
}
