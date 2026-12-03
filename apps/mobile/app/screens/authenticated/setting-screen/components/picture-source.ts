import { Platform } from 'react-native';
import type { ImagePickerOptions } from 'expo-image-picker';

// Google Play's photo and video permissions policy: an app that only needs a picture now and then
// must use the system photo picker, not READ_MEDIA_IMAGES / READ_MEDIA_VIDEO. So on Android the
// app never reads the media library (app.template.json blocks those permissions) and "Recent
// pictures" opens the system photo picker, which lists the recent pictures itself. iOS keeps the grid.
export const canBrowseLibrary = Platform.OS !== 'android';

// An avatar or a team logo is a picture: the picker offers no videos.
export const pickPictureOptions: ImagePickerOptions = {
	mediaTypes: ['images'],
	allowsEditing: true,
	quality: 1
};
