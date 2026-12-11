import { ComparatifView, comparatifPageMetadata } from '@/components/comparatif/ComparatifView';

/* The software comparison in French. English: /en/cut-list-software-comparison; Arabic: /ar/cut-list-software-comparison. */

export const metadata = comparatifPageMetadata('fr');

export default function ComparatifPage() {
  return <ComparatifView locale="fr" />;
}
