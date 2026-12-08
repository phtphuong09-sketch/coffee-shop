// Talks to the Google Apps Script that stores orders in your Google Sheet.
window.shopApi = async function (action, data) {
  const url = window.ORDERS_URL;
  if (!url) throw new Error('NOT_SET_UP');
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      // text/plain keeps this a "simple" request, which Google Apps Script accepts from any website
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action: action }, data || {})),
    });
  } catch (e) {
    throw new Error('Could not reach the order system. Check your internet connection and try again.');
  }
  let out;
  try { out = await res.json(); } catch (e) { throw new Error('The order system gave an unexpected reply. Check the Apps Script deployment.'); }
  if (out && out.error) throw new Error(out.error);
  return out;
};
