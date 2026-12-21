// Bundle Firebase Admin and its ESM-only auth dependencies together. This also
// works when the Node runtime does not allow require() of ES modules.
import server from '../build/autoport.cjs';

export default server.default;
