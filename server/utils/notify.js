const supabase = require('../config/supabase');
const { sendEmail, emailTemplate } = require('./mailer');

/* title and message can hold what people typed (a research title): in the email they are text, never HTML */
const escapeHtml = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * Sends BOTH an in-app notification and an email to a user.
 * Usage: await notifyUser({ user_id, proposal_id, notif_type, title, message });
 */
const notifyUser = async ({ user_id, proposal_id = null, notif_type, title, message }) => {
  try {
    // 1. In-app notification
    const { data: notif } = await supabase
      .from('notifications')
      .insert({ user_id, proposal_id, notif_type, title, message })
      .select('notif_id')
      .single();

    // 2. Email notification
    const { data: user } = await supabase
      .from('users')
      .select('email')
      .eq('user_id', user_id)
      .single();

    if (user?.email) {
      await sendEmail({
        to:       user.email,
        subject:  `AYON: ${String(title).replace(/[\r\n]+/g, ' ')}`,
        html:     emailTemplate(escapeHtml(title), escapeHtml(message)),
        notif_id: notif?.notif_id || null,
      });
    }
  } catch (err) {
    console.error('notifyUser error:', err.message);
  }
};

module.exports = { notifyUser };