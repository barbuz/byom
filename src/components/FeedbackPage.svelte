<script>
  import { onMount, tick, untrack } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import {
    FEEDBACK_EMAIL,
    attachmentFilename,
    buildFeedbackMessage,
    buildMailtoReport,
    clearFeedbackAttachment,
    feedbackSubject,
    formatAttachmentSize,
    getFeedbackAttachment,
    submitFeedback,
  } from '../lib/feedback.js';
  import '../styles/FeedbackPage.css';

  let { kind = 'bug', onclose } = $props();

  // The log was prepared on the click that opened this page; it is read once,
  // and kept in memory until the report is sent or the page is closed.
  const attachment = getFeedbackAttachment();

  // The page is mounted fresh for each opening; the prop is the opening kind.
  let selectedKind = $state(untrack(() => (kind === 'note' ? 'note' : 'bug')));
  let text = $state('');
  let email = $state('');
  let website = $state('');
  let includeLog = $state(true);
  let includeContext = $state(true);
  let sending = $state(false);
  let sent = $state(false);
  let error = $state('');
  let copied = $state(false);
  let copyFailed = $state(false);
  let messageField = $state(null);
  let heading = $state(null);
  let copyTimer = null;
  let logUrl = $state('');

  const isBug = $derived(selectedKind === 'bug');
  const trimmed = $derived(text.trim());
  const copyKey = /Mac|iPhone|iPad/.test(navigator.platform ?? '') ? '⌘C' : 'Ctrl+C';

  const contextLines = $derived([
    `browser: ${navigator.userAgent}`,
    `screen: ${window.innerWidth}×${window.innerHeight}`,
  ]);

  const message = $derived(
    buildFeedbackMessage({
      kind: selectedKind,
      text,
      attachment,
      includeLog,
      context: isBug && includeContext ? contextLines : null,
    }),
  );

  const messageWithoutLog = $derived(
    buildFeedbackMessage({
      kind: selectedKind,
      text,
      attachment: null,
      includeLog: false,
      context: isBug && includeContext ? contextLines : null,
    }),
  );

  const mailto = $derived(
    buildMailtoReport({
      subject: feedbackSubject(selectedKind),
      withLog: message,
      withoutLog: messageWithoutLog,
    }),
  );

  const filename = $derived(attachment ? attachmentFilename(attachment) : 'muaps-log.txt');

  onMount(() => {
    heading?.focus();

    const url = attachment
      ? URL.createObjectURL(new Blob([attachment.text], { type: 'text/plain;charset=utf-8' }))
      : '';
    logUrl = url;

    return () => {
      if (copyTimer) clearTimeout(copyTimer);
      if (url) URL.revokeObjectURL(url);
    };
  });

  function close() {
    clearFeedbackAttachment();
    onclose?.();
  }

  function handleKeydown(event) {
    if (event.key === 'Escape') close();
  }

  async function send() {
    if (!trimmed || sending) return;

    if (website) {
      // Honeypot: a bot filled a field no person can see. Accept quietly.
      sent = true;
      clearFeedbackAttachment();
      return;
    }

    sending = true;
    error = '';
    try {
      await submitFeedback({
        subject: feedbackSubject(selectedKind),
        message,
        email: email.trim(),
      });
      sent = true;
      clearFeedbackAttachment();
    } catch (failure) {
      error =
        failure?.name === 'AbortError'
          ? 'The form service did not answer in time. Try again, or send it by email.'
          : failure?.message || 'The report could not be sent. Try again, or send it by email.';
    } finally {
      sending = false;
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      copied = true;
      copyFailed = false;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { copied = false; }, 2000);
    } catch {
      copyFailed = true;
      await tick();
      messageField?.focus();
      messageField?.select();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<main class="feedback-page">
  <div class="feedback-inner">
    <header class="feedback-header">
      <button type="button" class="feedback-back" onclick={close} aria-label="Back">
        <Icon name="arrow-left" size={18} />
      </button>
      <h1 bind:this={heading} tabindex="-1">Feedback</h1>
    </header>

    {#if sent}
      <section class="feedback-done" aria-live="polite">
        <Icon name="check" size={30} />
        <h2>Sent. Thank you.</h2>
        <p>
          {#if email.trim()}
            I'll write back to {email.trim()} if there is something to say.
          {:else}
            Reports are read by one person, so a reply can take a while.
          {/if}
        </p>
        <button type="button" class="feedback-primary" onclick={close}>Close</button>
      </section>
    {:else}
      <form
        class="feedback-form"
        onsubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <fieldset class="feedback-kinds">
          <legend class="feedback-sr-only">what kind</legend>
          <label class:active={isBug}>
            <input type="radio" name="kind" value="bug" bind:group={selectedKind} />
            <span>report a bug</span>
          </label>
          <label class:active={!isBug}>
            <input type="radio" name="kind" value="note" bind:group={selectedKind} />
            <span>tell me something</span>
          </label>
        </fieldset>

        <p class="feedback-lede">
          {#if isBug}
            Say what you were doing and what you expected. If you leave your email below I'll let you
            know when the bug is fixed.
          {:else}
            Anything: something you'd like to see, a question, what you think of the app.
          {/if}
        </p>

        <div class="feedback-field">
          <label class="feedback-label" for="feedback-what">
            {isBug ? 'what happened' : 'what do you want to tell me'}
          </label>
          <textarea
            id="feedback-what"
            bind:value={text}
            maxlength="1000"
            rows="6"
            required
            spellcheck="true"
            placeholder={isBug
              ? 'my pin landed in the sea, roughly where a lighthouse is not'
              : 'the grid lines were the thing that made this click for me'}
          ></textarea>
          <span class="feedback-count">{text.length}/1000</span>
        </div>

        <div class="feedback-field">
          <label class="feedback-label" for="feedback-email">email <em>optional</em></label>
          <input
            id="feedback-email"
            type="email"
            bind:value={email}
            autocomplete="email"
            placeholder="only if you'd like a reply"
          />
        </div>

        <div class="feedback-trap" aria-hidden="true">
          <label for="feedback-website">website</label>
          <input id="feedback-website" type="text" bind:value={website} tabindex="-1" autocomplete="off" />
        </div>

        {#if isBug}
          <div class="feedback-attached">
            <span class="feedback-label">attached</span>

            <div class="feedback-block">
              <pre class="feedback-context" class:feedback-log--off={!includeContext}>{contextLines.join('\n')}</pre>
              <label class="feedback-tick">
                <input type="checkbox" bind:checked={includeContext} />
                <span>send the browser and screen size</span>
              </label>
            </div>

            {#if attachment}
              <div class="feedback-block">
                <div class="feedback-block-head">
                  <span>
                    {attachment.label} · {formatAttachmentSize(attachment.text)} · v{attachment.version}
                  </span>
                  {#if logUrl}
                    <a href={logUrl} download={filename}>download</a>
                  {/if}
                </div>
                <label class="feedback-tick">
                  <input type="checkbox" bind:checked={includeLog} />
                  <span>send the log with it</span>
                </label>
                <pre class="feedback-log" class:feedback-log--off={!includeLog}>{attachment.text}</pre>
                <p class="feedback-fineprint">
                  The log stays on this device until you send it. It carries the coordinates of your
                  GPS fix and of every reference point, which is what makes a misplaced pin
                  diagnosable — untick it if that is more than you want to send.
                </p>
              </div>
            {/if}
          </div>
        {/if}

        {#if error}
          <p class="feedback-error" role="alert">{error}</p>
        {/if}

        <div class="feedback-actions">
          <button type="submit" class="feedback-primary" disabled={!trimmed || sending}>
            {sending ? 'sending…' : 'send it'}
          </button>
          <button type="button" onclick={copy}>{copied ? 'copied' : 'copy instead'}</button>
        </div>

        {#if copyFailed}
          <div class="feedback-copy-fallback">
            <p>couldn't reach the clipboard — the report is selected, press {copyKey}</p>
            <textarea bind:this={messageField} readonly value={message}></textarea>
          </div>
        {/if}

        <p class="feedback-hint">
          Screenshots can't come through this form. If a picture is the point,
          <a href={mailto.href}>send it by email</a> — {mailto.hint}
        </p>

        <p class="feedback-note">Delivered by Web3Forms. Nothing else is collected.</p>
      </form>
    {/if}
  </div>
</main>
