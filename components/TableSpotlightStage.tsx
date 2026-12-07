import { Mic2 } from 'lucide-react';
import type { TableSpotlight } from '@/lib/table-spotlight';
import styles from './table-spotlight.module.css';

export default function TableSpotlightStage({ spotlight }: { spotlight: Pick<TableSpotlight, 'table' | 'prompt'> | null }) {
  const title = spotlight?.table.name || 'A preparar a próxima mesa';
  return (
    <div className={styles.stage}>
      <div className={styles.beams} aria-hidden="true" />
      <div className={styles.stageContent}>
        <span className={styles.stageLabel}><Mic2 aria-hidden="true" /><span>Mesa no ar</span></span>
        <h1 data-long-name={title.length > 32}>{title}</h1>
        {spotlight?.prompt && <p>{spotlight.prompt}</p>}
      </div>
    </div>
  );
}
