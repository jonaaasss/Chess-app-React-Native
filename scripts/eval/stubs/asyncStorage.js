// In-memory AsyncStorage for the evaluation. A placeholder Lichess token: the
// cloud session's proxy supplies the real one.
const data = new Map([['lichess.token', 'lip_placeholder']]);
const api = {
  getItem: async (k) => (data.has(k) ? data.get(k) : null),
  setItem: async (k, v) => void data.set(k, v),
  removeItem: async (k) => void data.delete(k),
  multiGet: async (keys) => keys.map((k) => [k, data.has(k) ? data.get(k) : null]),
  getAllKeys: async () => [...data.keys()]
};
module.exports = { __esModule: true, default: api, ...api };
