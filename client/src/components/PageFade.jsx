import { motion, useReducedMotion } from 'framer-motion';

// A page fades and rises in when the fan arrives. With "reduce motion" switched on it only fades:
// the starting offset is left out too, or the page would sit lower and then jump into place.
export default function PageFade({ children }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: 'easeOut' }}>
      {children}
    </motion.div>
  );
}
