import TableVoteGuest from '@/components/TableVoteGuest';

export default async function TableVotePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <TableVoteGuest slug={slug} />;
}
