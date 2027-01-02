/**
 * Smart browser geolocation helper for Staff Self-Attendance.
 *
 * - Always calls `navigator.geolocation.getCurrentPosition` directly when state is
 *   `'prompt'` or `'granted'` so the browser shows its native Allow Location dialog.
 * - Automatically retries once with lower accuracy (Wi-Fi / Cell tower) when
 *   high-accuracy GPS times out or is unavailable indoors.
 * - Returns clear typed errors so the UI can guide the user accurately.
 */

const getPositionOnce = (options) =>
  new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      const err = new Error('Geolocation is not supported by this browser.');
      err.geoCode = 'UNSUPPORTED';
      reject(err);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(pos),
      (err) => reject(err),
      options
    );
  });

export const getPermissionState = async () => {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return 'unknown';
    }
    const status = await navigator.permissions.query({ name: 'geolocation' });
    return status?.state || 'unknown'; // 'granted' | 'prompt' | 'denied'
  } catch {
    return 'unknown';
  }
};

export const requestAttendanceLocation = async () => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return {
      ok: false,
      code: 'UNSUPPORTED',
      title: 'Location Not Supported',
      message: 'This browser does not support GPS location. Please open the portal in Google Chrome or Safari.',
    };
  }

  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      ok: false,
      code: 'INSECURE',
      title: 'HTTPS Required for Location',
      message: 'GPS location only works on secure HTTPS pages. Please open the app over a secure HTTPS URL.',
    };
  }

  const permState = await getPermissionState();
  if (permState === 'denied') {
    return {
      ok: false,
      code: 'DENIED',
      title: 'Location Permission Blocked',
      message:
        'Location is currently blocked for this website in your browser settings. Please allow Location permission and tap Try Again.',
    };
  }

  try {
    // 1st attempt: High-accuracy GPS (also triggers native browser Allow prompt when state is 'prompt')
    const pos = await getPositionOnce({
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 0,
    });
    return {
      ok: true,
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
    };
  } catch (firstErr) {
    // Permission denied by user or system policy — do NOT retry blindly
    if (firstErr?.code === 1) {
      const msg = String(firstErr?.message || '').toLowerCase();
      const policyBlocked = msg.includes('permissions policy');
      return {
        ok: false,
        code: 'DENIED',
        title: policyBlocked ? 'Location Blocked by Browser Policy' : 'Location Permission Needed',
        message: policyBlocked
          ? 'Please close and reopen the app/page (hard refresh) so updated location permissions load, then try again.'
          : 'Please tap "Allow" when your browser asks for location access. If no prompt appeared, enable Location for this site in Browser Settings and turn on Phone GPS.',
      };
    }

    // 2nd attempt (indoors / weak GPS): Wi-Fi / mobile network location fallback
    try {
      const fallbackPos = await getPositionOnce({
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 60000,
      });
      return {
        ok: true,
        latitude: fallbackPos.coords.latitude,
        longitude: fallbackPos.coords.longitude,
        accuracy: fallbackPos.coords.accuracy,
      };
    } catch (secondErr) {
      if (secondErr?.code === 1) {
        return {
          ok: false,
          code: 'DENIED',
          title: 'Location Permission Needed',
          message:
            'Please allow Location access for this website in your browser settings and ensure Phone GPS is ON.',
        };
      }
      if (secondErr?.code === 3) {
        return {
          ok: false,
          code: 'TIMEOUT',
          title: 'Location Timed Out',
          message:
            'Could not get your GPS signal in time. Turn on Phone Location/GPS (High Accuracy), move near a window or outdoors, and tap Try Again.',
        };
      }
      return {
        ok: false,
        code: 'UNAVAILABLE',
        title: 'Phone GPS / Location is Off',
        message:
          'Unable to detect your location. Please turn ON your phone\'s Location (GPS) toggle and tap Try Again.',
      };
    }
  }
};
