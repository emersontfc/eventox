import { galaSceneMessage, type GalaScene } from '@/lib/gala-scenes';
import styles from './gala-stage-scene.module.css';

export default function GalaStageScene({ scene, eventTitle, hostName }: {
  scene: GalaScene;
  eventTitle: string;
  hostName: string;
}) {
  return (
    <div className={styles.scene} data-scene={scene.id}>
      <div className={styles.ornament} aria-hidden="true" />
      {scene.id === 'gala_fogos' && (
        <div className={styles.fireworks} aria-hidden="true">
          <span /><span />
        </div>
      )}
      <div className={styles.frame} aria-hidden="true" />
      <div className={styles.copy}>
        <p className={styles.eventName}>{eventTitle}</p>
        <h2>{scene.title}</h2>
        <p className={styles.line}>{galaSceneMessage(scene, hostName)}</p>
      </div>
    </div>
  );
}
