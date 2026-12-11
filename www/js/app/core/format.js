/* Money as shown in the app. */
export const money = (n) => "£" + (Math.round(n * 100) / 100).toFixed(2);
export const pounds = (n) => "£" + n.toLocaleString("en-GB");
