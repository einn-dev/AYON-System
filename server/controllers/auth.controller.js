const bcrypt   = require('bcryptjs');
const { placeProblem } = require('../utils/colleges');

/* contact number: as on the pages, 11 digits starting with 09 (e.g. 09123456789) */
const PHONE_RE  = /^09\d{9}$/;
const PHONE_MSG = 'Contact number must be exactly 11 digits, numbers only, starting with 09 (e.g. 09123456789).';
const jwt      = require('jsonwebtoken');
const supabase = require('../config/supabase');
const { logAudit, fullName } = require('../utils/audit');
const { notifyRole } = require('../utils/roleNotify');
const { personName } = require('../utils/names');
const { passwordProblem } = require('../utils/passwordRule');

/* Register accepts MSU Main Campus emails only: students (@s.msumain.edu.ph)
   and faculty and staff (@msumain.edu.ph). Keep the same rule in client/src/components/RegisterForm.jsx. */
const MSU_EMAIL = /@(s\.)?msumain\.edu\.ph$/;
const SET_BY_ADMIN = ['chairperson', 'research_coordinator', 'college_dean'];   // college endorsers: their college is set by the Admin
const MSU_EMAIL_MSG = 'Please use your MSU Main Campus email (ending in @s.msumain.edu.ph or @msumain.edu.ph).';
const {
  TOKEN_TTL_MS, newToken, hashToken, sendVerificationEmail,
} = require('../utils/verification');

const RESEND_WAIT_MS = 60 * 1000;            // at least 1 minute between emails to the same address

/* verification_expires = (time the email was sent) + TTL,
   so we can work backwards to know when it was last sent.               */
const sentTooRecently = (expires) => {
  if (!expires) return false;
  const sentAt = new Date(expires).getTime() - TOKEN_TTL_MS;
  return Date.now() - sentAt < RESEND_WAIT_MS;
};

/* Sends the verification email without making the caller wait.
   (sendEmail never throws and logs the result; the catch is only a safety net.) */
const sendInBackground = (user, token) => {
  Promise.resolve()
    .then(() => sendVerificationEmail(user, token))
    .catch((err) => console.error('Background verification email failed:', err.message || err));
};

/* ── PUBLIC REGISTER — always creates a RESEARCHER account ──
   The account stays locked until the emailed link is clicked.          */
const register = async (req, res) => {
  const {
    email, password, first_name, middle_name, last_name,
    employee_id, department, college, contact_number,
  } = req.body;

  if (!email || !password || !first_name || !last_name) {
    return res.status(400).json({ message: 'Please fill in all required fields.' });
  }
  const middle = String(middle_name || '').replace(/\s+/g, ' ').trim();
  if (!middle) {
    return res.status(400).json({ message: 'Please enter your middle name.' });
  }
  if (contact_number && !PHONE_RE.test(String(contact_number).trim())) {
    return res.status(400).json({ message: PHONE_MSG });
  }
  /* a new account is a researcher: their college and department decide who endorses
     their submissions, so they must be from the list (not just filled in on the page) */
  const placeBad = placeProblem(college, department, { needDepartment: true });
  if (placeBad) return res.status(400).json({ message: placeBad });
  if (middle.length > 50 || String(first_name).trim().length > 50 || String(last_name).trim().length > 50) {
    return res.status(400).json({ message: 'Names can be up to 50 characters.' });
  }
  const pwProblem = passwordProblem(password);
  if (pwProblem) return res.status(400).json({ message: pwProblem });

  const emailLc = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLc)) {
    return res.status(400).json({ message: 'Please enter a valid email address.' });
  }
  /* only MSU Main Campus accounts can sign up (the Administrator can still add other emails) */
  if (!MSU_EMAIL.test(emailLc)) {
    return res.status(400).json({ message: MSU_EMAIL_MSG });
  }

  try {
    const { data: existing, error: findErr } = await supabase
      .from('users')
      .select('user_id, email_verified, verification_expires')
      .eq('email', emailLc)
      .maybeSingle();

    if (findErr) throw findErr;

    // A verified account already owns this email -> not allowed
    if (existing?.email_verified) {
      return res.status(409).json({
        message: 'This email is already registered. Please sign in instead.',
      });
    }

    // An unverified sign-up exists: don't spam the inbox
    if (existing && sentTooRecently(existing.verification_expires)) {
      return res.status(429).json({
        message: 'A verification email was just sent to this address. Please wait a minute before trying again.',
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const token = newToken();

    const fields = {
      password:       hashedPassword,
      first_name,
      middle_name:    middle,
      last_name,
      employee_id:    employee_id    || null,
      department:     String(department).trim(),
      college:        String(college).trim(),
      contact_number: contact_number || null,
      email_verified:          false,
      verification_token_hash: hashToken(token),
      verification_expires:    new Date(Date.now() + TOKEN_TTL_MS).toISOString(),
    };

    let userId;
    if (existing) {
      // An earlier sign-up with this email was never verified,
      // so this attempt replaces it (the old link stops working).
      const { error } = await supabase
        .from('users').update(fields).eq('user_id', existing.user_id);
      if (error) throw error;
      userId = existing.user_id;
    } else {
      const { data: newUser, error } = await supabase
        .from('users')
        .insert({ email: emailLc, ...fields })
        .select('user_id')
        .single();
      if (error) throw error;
      userId = newUser.user_id;
    }

    /* SECURITY: public sign-ups are ALWAYS researchers. */
    const { data: roleRow } = await supabase
      .from('user_roles').select('role_id').eq('user_id', userId).maybeSingle();

    if (!roleRow) {
      const { error: roleError } = await supabase
        .from('user_roles').insert({ user_id: userId, role_type: 'researcher' });
      if (roleError) throw roleError;
    }

    // The email is sent AFTER we answer, so the person never waits for the email
    // provider. If it fails, it shows as "failed" in the Admin Email Log and the
    // person can press "Resend" on the Check-your-email screen.
    sendInBackground({ email: emailLc, first_name }, token);

    return res.status(201).json({
      message: 'Account created. We are sending a verification email. Please check your inbox.',
      emailSent: true,
      email: emailLc,
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ message: 'Server error. Please try again.' });
  }
};

/* ── VERIFY EMAIL (called by the /verify-email page) ── */
const verifyEmail = async (req, res) => {
  const { token } = req.body;

  if (!token || typeof token !== 'string') {
    return res.status(400).json({
      message: 'This verification link is incomplete. Please use the link from your email.',
      code: 'TOKEN_INVALID',
    });
  }

  try {
    const { data: user, error } = await supabase
      .from('users')
      .select('user_id, email, first_name, middle_name, last_name, email_verified, verification_expires')
      .eq('verification_token_hash', hashToken(token))
      .maybeSingle();

    if (error) throw error;

    if (!user) {
      return res.status(400).json({
        message: 'This verification link is invalid or has been replaced by a newer one.',
        code: 'TOKEN_INVALID',
      });
    }

    if (user.email_verified) {
      return res.status(200).json({ message: 'Your email is already verified. You can sign in.' });
    }

    if (!user.verification_expires || new Date(user.verification_expires) < new Date()) {
      return res.status(400).json({
        message: 'This verification link has expired. Please request a new one.',
        code: 'TOKEN_EXPIRED',
      });
    }

    const { error: updErr } = await supabase
      .from('users')
      .update({ email_verified: true, verification_expires: null })
      .eq('user_id', user.user_id);

    if (updErr) throw updErr;

    /* tell the Admin a new account is ready (never blocks the verification) */
    await notifyRole('admin', {
      notif_type: 'general',
      title: 'New account verified',
      message: `${personName(user) || 'A new researcher'} (${user.email}) verified their email and can now sign in as a Researcher.`,
    });

    return res.status(200).json({ message: 'Your email has been verified. You can now sign in.' });
  } catch (err) {
    console.error('Verify email error:', err);
    return res.status(500).json({ message: 'Server error. Please try again.' });
  }
};

/* ── RESEND VERIFICATION EMAIL ──
   Always gives the same answer, so nobody can use this
   to find out which emails have accounts.                              */
const resendVerification = async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ message: 'Please enter your email address.' });
  }

  const generic = {
    message: 'If this email has an account waiting for verification, a new link has been sent. Please check your inbox and spam folder.',
  };

  try {
    const emailLc = String(email).trim().toLowerCase();

    const { data: user, error } = await supabase
      .from('users')
      .select('user_id, first_name, email_verified, verification_expires')
      .eq('email', emailLc)
      .maybeSingle();

    if (error) throw error;

    if (user && !user.email_verified && !sentTooRecently(user.verification_expires)) {
      const token = newToken();

      const { error: updErr } = await supabase
        .from('users')
        .update({
          verification_token_hash: hashToken(token),
          verification_expires:    new Date(Date.now() + TOKEN_TTL_MS).toISOString(),
        })
        .eq('user_id', user.user_id);

      if (updErr) throw updErr;

      sendInBackground({ email: emailLc, first_name: user.first_name }, token);
    }

    return res.status(200).json(generic);
  } catch (err) {
    console.error('Resend verification error:', err);
    return res.status(500).json({ message: 'Server error. Please try again.' });
  }
};

/* ── LOGIN ──
   user_roles has TWO foreign keys to users (user_id, assigned_by),
   so the join must be disambiguated with !user_roles_user_id_fkey      */
/* a bcrypt hash of a random value nobody knows: compared against when the email is unknown */
const DUMMY_HASH = bcrypt.hashSync(require('crypto').randomBytes(24).toString('hex'), 10);

const login = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  try {
    const findUser = (extra) => supabase
      .from('users')
      .select(`
        user_id, email, password, first_name, middle_name, last_name, avatar_url, is_active, email_verified,
        user_roles!user_roles_user_id_fkey ( role_type )${extra}
      `)
      .eq('email', String(email).trim().toLowerCase())
      .maybeSingle();

    let { data: user, error } = await findUser(', must_change_password');

    // the password SQL file was not run yet: sign-in must still work
    if (error && /must_change_password/.test(error.message || '')) {
      ({ data: user, error } = await findUser(''));
    }

    if (error) {
      console.error('Login query error:', error);
      return res.status(500).json({ message: 'Server error. Please try again.' });
    }

    // Who is trying to sign in (used for the Audit Log; never includes the password)
    const who = user ? {
      user_id: user.user_id,
      name:    fullName(user),
      role:    user.user_roles?.[0]?.role_type || 'researcher',
    } : null;
    const failedLogin = (reason) => logAudit(req, {
      action:     'login_failed',
      actor:      who,
      targetType: 'user',
      targetId:   user?.user_id,
      targetName: user ? fullName(user) : String(email).trim().toLowerCase().slice(0, 200),
      details:    { reason },
    });

    /* The password is checked before anything else is said about the account, so a stranger
       can't learn which emails exist or are deactivated. An unknown email still takes the time
       of one password check, so it can't be told apart by how long the answer takes. */
    const isMatch = await bcrypt.compare(String(password), user?.password || DUMMY_HASH);

    if (!user) {
      failedLogin('unknown_email');
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    if (!isMatch) {
      failedLogin(user.is_active ? 'wrong_password' : 'wrong_password_deactivated');
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    if (!user.is_active) {
      failedLogin('account_deactivated');
      return res.status(403).json({ message: 'Your account has been deactivated.' });
    }

    // Checked AFTER the password, so strangers can't probe which emails exist
    if (user.email_verified === false) {
      failedLogin('email_not_verified');
      return res.status(403).json({
        message: 'Please verify your email address first. We sent a link to your inbox when you registered.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const role  = user.user_roles?.[0]?.role_type || 'researcher';
    logAudit(req, {
      action:     'login_success',
      actor:      { user_id: user.user_id, name: fullName(user), role },
      targetType: 'user',
      targetId:   user.user_id,
      targetName: fullName(user),
    });
    const token = jwt.sign(
      {
        user_id:    user.user_id,
        email:      user.email,
        first_name: user.first_name,
        last_name:  user.last_name,
        role,
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN }
    );

    return res.status(200).json({
      message: 'Login successful.',
      token,
      user: {
        user_id:    user.user_id,
        email:      user.email,
        first_name: user.first_name,
        middle_name: user.middle_name || null,
        last_name:  user.last_name,
        avatar_url: user.avatar_url || null,
        role,
        must_change_password: user.must_change_password === true,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ message: 'Server error. Please try again.' });
  }
};

/* ── GET PROFILE ── */
const getProfile = async (req, res) => {
  try {
    const { data: user, error } = await supabase
      .from('users')
      .select(`
        user_id, email, first_name, middle_name, last_name, avatar_url,
        employee_id, department, college,
        contact_number, created_at,
        user_roles!user_roles_user_id_fkey ( role_type )
      `)
      .eq('user_id', req.user.user_id)
      .single();

    if (error || !user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    return res.status(200).json({
      user: { ...user, role: user.user_roles?.[0]?.role_type },
    });
  } catch (err) {
    console.error('Profile error:', err);
    return res.status(500).json({ message: 'Server error.' });
  }
};

/* ── UPDATE PROFILE ── */
const updateProfile = async (req, res) => {
  const {
    first_name, middle_name, last_name, department,
    college, contact_number, password,
  } = req.body;

  // Passwords are changed ONLY through POST /auth/change-password, which asks for the
  // current password. Refusing it here closes the old way around that check.
  if (password) {
    return res.status(400).json({
      message: 'To change your password, use the Change password section and enter your current password.',
    });
  }

  try {
    /* College and department are set by the Administrator (Admin → User Accounts → Edit):
       for a college endorser they decide whose research they endorse, and for a researcher
       which college endorses their submissions. A researcher whose college or department is
       still empty (an older account) may fill it in once. */
    let placeOpen = false;
    if (college !== undefined || department !== undefined) {
      const { data: me, error: meErr } = await supabase
        .from('users').select('college, department').eq('user_id', req.user.user_id).maybeSingle();
      if (meErr) throw meErr;
      const has = (v) => !!String(v || '').trim();
      const differs = (sent, now) => sent !== undefined && String(sent || '').trim() !== String(now || '').trim();
      const changing = !!me && (differs(college, me.college) || differs(department, me.department));
      placeOpen = req.user.role === 'researcher' && !(has(me?.college) && has(me?.department));
      if (changing && SET_BY_ADMIN.includes(req.user.role)) {
        return res.status(403).json({
          message: 'Only the Administrator can change your college or department, because it decides which submissions you endorse.',
          code: 'PLACE_SET_BY_ADMIN',
        });
      }
      if (changing && req.user.role === 'researcher' && !placeOpen) {
        return res.status(403).json({
          message: 'To change your college or department, please contact the Administrator.',
          code: 'PLACE_SET_BY_ADMIN',
        });
      }
    }

    const updates = {};
    for (const [k, v] of [['first_name', first_name], ['last_name', last_name]]) {
      if (v === undefined || v === null) continue;
      const n = String(v).replace(/\s+/g, ' ').trim();
      if (!n) return res.status(400).json({ message: 'First and last name cannot be empty.' });
      if (n.length > 50) return res.status(400).json({ message: 'Names can be up to 50 characters.' });
      updates[k] = n;
    }
    // sent as empty = cleared (an older account may have no middle name)
    if (middle_name !== undefined) {
      const m = String(middle_name || '').replace(/\s+/g, ' ').trim();
      if (m.length > 50) return res.status(400).json({ message: 'Names can be up to 50 characters.' });
      updates.middle_name = m || null;
    }
    if (placeOpen && (college || department)) {
      /* filled in once, so it has to be a real college and one of its departments */
      const placeBad = placeProblem(college, department, { needDepartment: true });
      if (placeBad) return res.status(400).json({ message: placeBad });
      updates.college    = String(college).trim();
      updates.department = String(department).trim();
    }
    // sent as empty / null = the person cleared the field, so the saved number is removed
    if (contact_number !== undefined) {
      const phone = String(contact_number || '').trim();
      if (phone && !PHONE_RE.test(phone)) return res.status(400).json({ message: PHONE_MSG });
      updates.contact_number = phone || null;
    }

    const { error } = await supabase
      .from('users')
      .update(updates)
      .eq('user_id', req.user.user_id);

    if (error) throw error;

    return res.status(200).json({ message: 'Profile updated successfully.' });
  } catch (err) {
    console.error('Update profile error:', err);
    return res.status(500).json({ message: 'Server error.' });
  }
};

/* ── PROFILE PICTURE ──
   The picture is saved in the same Supabase Storage bucket as the proposals,
   inside the  avatars/  folder, and only its public link is kept in users.avatar_url. */
const AVATAR_FOLDER = 'avatars/';

/* Look at the first bytes of the file, so a renamed file can't sneak in as a picture. */
const detectImageType = (buf) => {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
};

/* public link  ->  path inside the bucket (only for pictures this feature saved) */
const avatarPathFromUrl = (url) => {
  if (!url) return null;
  const marker = `/${process.env.SUPABASE_BUCKET}/`;
  const i = String(url).indexOf(marker);
  if (i === -1) return null;
  const path = decodeURIComponent(String(url).slice(i + marker.length).split('?')[0]);
  return path.startsWith(AVATAR_FOLDER) ? path : null;
};

/* deleting the old picture is housekeeping: if it fails, nothing is lost */
const deleteStoredAvatar = async (url) => {
  const path = avatarPathFromUrl(url);
  if (!path) return;
  try {
    await supabase.storage.from(process.env.SUPABASE_BUCKET).remove([path]);
  } catch (err) {
    console.warn('Could not delete old avatar:', err.message);
  }
};

/* ── UPLOAD / CHANGE PROFILE PICTURE ── */
const uploadAvatar = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: 'Please choose a picture to upload.' });
  }

  const type = detectImageType(req.file.buffer);
  if (!type) {
    return res.status(400).json({ message: 'Please choose a JPG, PNG or WEBP picture.' });
  }

  const userId = req.user.user_id;
  const bucket = process.env.SUPABASE_BUCKET;
  const path   = `${AVATAR_FOLDER}${userId}-${Date.now()}.${type.ext}`;   // new name every time, so browsers never show an old copy

  try {
    const { data: current, error: findErr } = await supabase
      .from('users').select('avatar_url').eq('user_id', userId).single();
    if (findErr) throw findErr;

    const { error: upErr } = await supabase.storage
      .from(bucket)
      .upload(path, req.file.buffer, { contentType: type.mime, upsert: false });
    if (upErr) throw upErr;

    const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(path);
    const avatar_url = urlData?.publicUrl;

    const { error: dbErr } = await supabase
      .from('users').update({ avatar_url }).eq('user_id', userId);
    if (dbErr) {
      await supabase.storage.from(bucket).remove([path]);   // don't leave an orphan file behind
      throw dbErr;
    }

    await deleteStoredAvatar(current?.avatar_url);
    return res.status(200).json({ message: 'Profile picture updated.', avatar_url });
  } catch (err) {
    console.error('Upload avatar error:', err);
    return res.status(500).json({ message: 'Could not save your picture. Please try again.' });
  }
};

/* ── REMOVE PROFILE PICTURE ── */
const removeAvatar = async (req, res) => {
  const userId = req.user.user_id;
  try {
    const { data: current, error: findErr } = await supabase
      .from('users').select('avatar_url').eq('user_id', userId).single();
    if (findErr) throw findErr;

    const { error } = await supabase
      .from('users').update({ avatar_url: null }).eq('user_id', userId);
    if (error) throw error;

    await deleteStoredAvatar(current?.avatar_url);
    return res.status(200).json({ message: 'Profile picture removed.', avatar_url: null });
  } catch (err) {
    console.error('Remove avatar error:', err);
    return res.status(500).json({ message: 'Could not remove your picture. Please try again.' });
  }
};

module.exports = {
  register, login, getProfile, updateProfile,
  verifyEmail, resendVerification,
  uploadAvatar, removeAvatar,
};