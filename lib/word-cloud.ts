export const WORD_CLOUD_MAX_LENGTH = 80;

export function wordCloudJoinPath(slug: string) {
  return `/${encodeURIComponent(slug)}/join?tab=wordcloud`;
}
