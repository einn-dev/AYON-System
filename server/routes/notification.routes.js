const express  = require('express');
const router   = express.Router();
const supabase = require('../config/supabase');
const { verifyToken } = require('../middleware/authMiddleware');

/* ── GET my notifications ── */
router.get('/', verifyToken, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', req.user.user_id)
      .order('date_sent', { ascending: false })
      .limit(100);

    if (error) throw error;
    return res.status(200).json({ notifications: data });
  } catch (err) {
    console.error('Notifications error:', err);
    return res.status(500).json({ message: 'Server error.' });
  }
});

/* ── PATCH mark ALL my notifications as read (one call, not one per notification) ── */
router.patch('/read-all', verifyToken, async (req, res) => {
  try {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', req.user.user_id)
      .eq('is_read', false);

    if (error) throw error;
    return res.status(200).json({ message: 'All marked as read.' });
  } catch (err) {
    console.error('Mark all read error:', err);
    return res.status(500).json({ message: 'Server error.' });
  }
});

/* ── PATCH mark as read ── */
router.patch('/:id/read', verifyToken, async (req, res) => {
  const id = String(req.params.id || '');
  /* a whole number that fits the column; anything else is no notification of anyone's */
  if (!/^\d{1,9}$/.test(id)) return res.status(404).json({ message: 'Notification not found.' });
  try {
    const { data, error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('notif_id', id)
      .eq('user_id',  req.user.user_id)
      .select('notif_id');

    if (error) throw error;
    /* someone else's notification looks the same as one that does not exist */
    if (!data || !data.length) return res.status(404).json({ message: 'Notification not found.' });
    return res.status(200).json({ message: 'Marked as read.' });
  } catch (err) {
    console.error('Mark read error:', err);
    return res.status(500).json({ message: 'Server error.' });
  }
});

/* ── GET unread count ── */
router.get('/unread-count', verifyToken, async (req, res) => {
  try {
    const { count, error } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', req.user.user_id)
      .eq('is_read',  false);

    if (error) throw error;
    return res.status(200).json({ count: count || 0 });
  } catch (err) {
    return res.status(500).json({ message: 'Server error.' });
  }
});

module.exports = router;