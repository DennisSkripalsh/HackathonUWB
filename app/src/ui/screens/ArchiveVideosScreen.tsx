import React from 'react';
import { Alert } from 'react-native';
import { useArchive } from '../../state';
import { ArchiveGalleryScreen } from './ArchiveGalleryScreen';

export function ArchiveVideosScreen() {
  const videos = useArchive(s => s.flaggedVideos);
  return (
    <ArchiveGalleryScreen
      title="Videos"
      subtitle={`${videos.length} flagged · most recent first`}
      glyph="▶"
      items={videos}
      isVideo
      onItemPress={item =>
        Alert.alert(item.title, `${item.source}\n\n${item.reason}`)
      }
    />
  );
}
