import React from 'react';
import { Alert } from 'react-native';
import { useArchive } from '../../state';
import { ArchiveGalleryScreen } from './ArchiveGalleryScreen';

export function ArchiveImagesScreen() {
  const images = useArchive(s => s.flaggedImages);
  return (
    <ArchiveGalleryScreen
      title="Images"
      subtitle={`${images.length} flagged · most recent first`}
      glyph="◳"
      items={images}
      onItemPress={item =>
        Alert.alert(item.title, `${item.source}\n\n${item.reason}`)
      }
    />
  );
}
