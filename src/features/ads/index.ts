// The AdSense publisher id is public (it is in every ad page's source). Site verification uses
// the meta tag and ads.txt only; the ad script itself stays unloaded until launch and consent (11.1).
export const ADSENSE_PUBLISHER = 'ca-pub-2122729043211307'

export const ADS_TXT = `google.com, ${ADSENSE_PUBLISHER.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`
