import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { registerUser } from '../services/authService';
import PasswordInput from './PasswordInput';
import { passwordNeeds, passwordScore, STRENGTH_LABELS } from './PasswordStrength';
import ResendVerification from './ResendVerification';
import logo from '../assets/ayon-logo.png';
import { COLLEGES, getDepartments } from '../data/Colleges';
import { FaArrowLeft, FaEnvelopeCircleCheck } from '../utils/icons';

const EMPTY_FORM = {
  first_name: '', middle_name: '', last_name: '', email: '',
  password: '', confirm_password: '',
  department: '', college: '', contact_number: '',
};

/* Contact number: digits only, must start with 09, at most 11 digits.
   Letters, symbols and spaces are thrown away as the person types or pastes. */
const cleanPhone = (raw) => {
  let v = String(raw).replace(/\D/g, '').slice(0, 11);
  if (v.length >= 1 && v[0] !== '0') v = '';
  if (v.length >= 2 && v[1] !== '9') v = v.slice(0, 1);
  return v;
};

const RegisterForm = () => {
  const [form,    setForm]    = useState(EMPTY_FORM);
  const [error,   setError]   = useState('');
  const [loading, setLoading] = useState(false);
  const [agreed,  setAgreed]  = useState(false);
  const [done,    setDone]    = useState(null);   // { email, emailSent } after sign-up

  const formRef  = useRef(null);
  const typedRef = useRef(false);   // turns true once the person really types

  /* Empties every field in React AND in the browser itself
     (the browser's autofill can fill a field without React knowing). */
  const clearFields = useCallback(() => {
    setForm(EMPTY_FORM);
    setAgreed(false);
    setError('');
    if (formRef.current) {
      formRef.current.querySelectorAll('input, select').forEach((el) => {
        if (el.type === 'checkbox') el.checked = false;
        else el.value = '';
      });
    }
  }, []);

  useEffect(() => {
    // 1) clear as soon as the page opens
    clearFields();

    // 2) Chrome sometimes autofills a moment AFTER the page loads,
    //    so clear again a few times, but never once the person started typing
    const timers = [150, 600, 1500].map((ms) =>
      setTimeout(() => { if (!typedRef.current) clearFields(); }, ms)
    );

    // 3) coming back with the browser's Back button can restore the old page
    const onPageShow = (e) => {
      if (e.persisted) {
        typedRef.current = false;
        clearFields();
      }
    };
    window.addEventListener('pageshow', onPageShow);

    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [clearFields]);

  const markTyped = () => { typedRef.current = true; };

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === 'college') {
      // a different college has different departments, so the old choice no longer applies
      setForm({ ...form, college: value, department: '' });
    } else {
      setForm({ ...form, [name]: name === 'contact_number' ? cleanPhone(value) : value });
    }
    setError('');
  };

  /* the same strength as Reset and Change Password (components/PasswordStrength.jsx) */
  const getStrength = (pw) => {
    const level = passwordScore(pw);
    const colors = ['#e0d3d5', '#e53e3e', '#dd6b20', '#b09519', '#38a169'];
    return { level, label: STRENGTH_LABELS[level], color: colors[level] };
  };

  const strength = getStrength(form.password);
  const departments = getDepartments(form.college);

  const validate = () => {
    if (!form.first_name.trim() || !form.middle_name.trim() || !form.last_name.trim())
      return 'First name, middle name and last name are required.';
    if ([form.first_name, form.middle_name, form.last_name].some(v => v.trim().length > 50))
      return 'Names can be up to 50 characters.';
    if (!form.email.trim())
      return 'Email address is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      return 'Please enter a valid email address.';
    /* MSU Main Campus accounts only (the server checks the same) */
    if (!/@(s\.)?msumain\.edu\.ph$/.test(form.email.trim().toLowerCase()))
      return 'Please use your MSU Main Campus email (ending in @s.msumain.edu.ph or @msumain.edu.ph).';
    if (!form.college)
      return 'Please select your college.';
    if (!form.department)
      return 'Please select your department.';
    if (form.contact_number && !/^09\d{9}$/.test(form.contact_number))
      return 'Contact number must be exactly 11 digits, numbers only, starting with 09 (e.g. 09123456789).';
    if (form.password.length < 8)
      return 'Password must be at least 8 characters.';
    if (!/[A-Z]/.test(form.password) || !/[0-9]/.test(form.password))
      return 'Password must contain at least one uppercase letter and one number.';
    if (form.password !== form.confirm_password)
      return 'Passwords do not match.';
    if (!agreed)
      return 'Please confirm your information and agree to the Terms of Service and Privacy Policy to continue.';
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const validationError = validate();
    if (validationError) return setError(validationError);

    setLoading(true);
    try {
      const res = await registerUser({
        first_name:     form.first_name.trim(),
        middle_name:    form.middle_name.trim(),
        last_name:      form.last_name.trim(),
        email:          form.email.trim().toLowerCase(),
        password:       form.password,
        department:     form.department.trim()     || null,
        college:        form.college               || null,
        contact_number: form.contact_number.trim() || null,
      });
      setDone({
        email:     res.data.email || form.email.trim().toLowerCase(),
        emailSent: res.data.emailSent !== false,
      });
    } catch (err) {
      setError(
        err.response?.data?.message ||
        (err.response
          ? 'Registration failed. Please try again.'
          : 'Cannot reach the server. It may be waking up. Please wait a minute and try again.')
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="reg-form-side as-register-side">
      {/* the normal registration form (kept mounted, just hidden, after sign-up
          so "Typed the wrong email?" brings back what was typed) */}
      <div className={`as-form-wrap${done ? ' is-hidden' : ''}`} aria-hidden={done ? 'true' : undefined}>
        <Link to="/" className="reg-mobile-head as-home-link" aria-label="AYON home page">
          <img src={logo} alt="AYON logo" />
          <span>AYON</span>
        </Link>

        <h2>Researcher Registration</h2>
        <p className="reg-sub">
          Fill in your details. We will email you a link to verify your account.
        </p>

        <form
          ref={formRef}
          onSubmit={handleSubmit}
          onKeyDown={markTyped}
          onMouseDown={markTyped}
          onPaste={markTyped}
          className="reg-grid"
          autoComplete="off"
        >
          <div className="form-group reg-third">
            <label htmlFor="reg-first-name">First Name <span className="req">*</span></label>
            <input id="reg-first-name" name="first_name" value={form.first_name} maxLength={50}
              onChange={handleChange} placeholder="Juan" autoComplete="off" />
          </div>

          <div className="form-group reg-third">
            <label htmlFor="reg-middle-name">Middle Name <span className="req">*</span></label>
            <input id="reg-middle-name" name="middle_name" value={form.middle_name} maxLength={50}
              onChange={handleChange} placeholder="Santos" autoComplete="off" />
          </div>

          <div className="form-group reg-third">
            <label htmlFor="reg-last-name">Last Name <span className="req">*</span></label>
            <input id="reg-last-name" name="last_name" value={form.last_name}
              onChange={handleChange} placeholder="Dela Cruz" autoComplete="off" />
          </div>

          <div className="form-group reg-half">
            <label htmlFor="reg-email-address">Email Address <span className="req">*</span></label>
            <input id="reg-email-address" type="text" name="email" value={form.email}
              onChange={handleChange} placeholder="you@s.msumain.edu.ph" autoComplete="off" />
          </div>

          <div className="form-group reg-half">
            <label htmlFor="reg-contact-number">Contact Number</label>
            <input id="reg-contact-number" name="contact_number" value={form.contact_number}
              onChange={handleChange} placeholder="09XXXXXXXXX" autoComplete="off"
              inputMode="numeric" maxLength={11} />
          </div>

          <div className="form-group reg-half reg-wide-sm">
            <label htmlFor="reg-college">College <span className="req">*</span></label>
            <select id="reg-college" name="college" value={form.college} title={form.college}
              onChange={handleChange} autoComplete="off">
              <option value="">— Select your college —</option>
              {COLLEGES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="form-group reg-half reg-wide-sm">
            <label htmlFor="reg-department">Department <span className="req">*</span></label>
            <select id="reg-department" name="department" value={form.department} title={form.department}
              onChange={handleChange} autoComplete="off" disabled={!form.college}>
              <option value="">
                {form.college ? '— Select your department —' : '— Select a college first —'}
              </option>
              {departments.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>

          <div className="form-group reg-third">
            <label htmlFor="reg-password">Password <span className="req">*</span></label>
            <PasswordInput id="reg-password" name="password" value={form.password}
              onChange={handleChange} placeholder="Min. 8 characters"
              autoComplete="new-password" />
          </div>

          <div className="form-group reg-third">
            <label htmlFor="reg-confirm-password">Confirm Password <span className="req">*</span></label>
            <PasswordInput id="reg-confirm-password" name="confirm_password" value={form.confirm_password}
              onChange={handleChange} placeholder="Repeat password"
              autoComplete="new-password" />
          </div>

          <div className="form-group reg-third reg-wide-sm">
            <label>Password Strength</label>
            <div className="reg-strength">
              <div className="reg-bars">
                {[1, 2, 3, 4].map(i => (
                  <span key={i}
                    style={i <= strength.level ? { background: strength.color } : undefined} />
                ))}
              </div>
              <span className="reg-strength-label"
                style={form.password ? { color: strength.color } : undefined}>
                {form.password ? strength.label : '8+ characters, 1 uppercase, 1 number'}
                {form.password && passwordNeeds(form.password) && (
                  <span className="reg-needs"> · {passwordNeeds(form.password)}</span>
                )}
              </span>
            </div>
          </div>

          <div className="reg-terms-group reg-span-3">
            <label className="reg-terms">
              <input type="checkbox" checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)} />
              <span>
                I confirm that my information is accurate, and I agree to the{' '}
                <a href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a>
                {' '}and{' '}
                <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
              </span>
            </label>
          </div>

          {error && <p className="auth-error reg-span-3">{error}</p>}

          <button type="submit" className="auth-btn reg-span-3" disabled={loading}>
            {loading ? 'Creating your account…' : 'Create Researcher Account'}
          </button>
        </form>

        <p className="reg-footer">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
        <p className="reg-note">
          MSIRC Staff, the MSIRC Director and the other roles are created by the Administrator.
        </p>
      </div>

      {/* after sign-up: "Check your email" */}
      {done && (
        <div className="as-done">
          <div className="as-done-icon"><FaEnvelopeCircleCheck /></div>
          <h2>Check Your Email</h2>

          {done.emailSent ? (
            <p className="as-done-text">
              We sent a verification link to<br />
              <strong>{done.email}</strong><br />
              Click the link in that email to activate your account.
              It is valid for 24 hours.
            </p>
          ) : (
            <p className="auth-error" style={{ textAlign: 'left' }}>
              Your account was created, but we could not send the verification
              email right now. Please press the button below to try again.
            </p>
          )}

          <p className="as-done-hint">Can&apos;t find it? Check your spam or junk folder.</p>

          <ResendVerification email={done.email} />

          <button type="button" className="as-link-btn" onClick={() => setDone(null)}>
            Typed the wrong email? Go back and fix it
          </button>

          <p className="reg-footer"><Link to="/login"><FaArrowLeft className="ic" />Back to sign in</Link></p>
        </div>
      )}
    </section>
  );
};

export default RegisterForm;