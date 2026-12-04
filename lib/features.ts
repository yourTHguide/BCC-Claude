// Feature switches. The Host Academy stays hidden from hosts until the owner
// has written the content (set NEXT_PUBLIC_ACADEMY=on in Vercel to show it).
export const ACADEMY_FOR_HOSTS = process.env.NEXT_PUBLIC_ACADEMY === 'on'
