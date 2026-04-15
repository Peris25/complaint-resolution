const express = require('express');
const path = require('path');
const { pool } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const SLA_HOURS = 1;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function mapComplaint(row) {
  const complaintAt = new Date(row.complaint_at);
  const end = row.resolved_at ? new Date(row.resolved_at) : new Date();
  const resolutionHours = (end - complaintAt) / 3600000;
  return {
    ...row,
    resolution_hours: Number(resolutionHours.toFixed(2)),
    sla_status: resolutionHours <= SLA_HOURS ? 'Within SLA' : 'Breached SLA',
  };
}

function validateStatus(status) {
  return ['Open', 'In progress', 'Pending customer', 'Resolved'].includes(status);
}

function validatePriority(priority) {
  return ['High', 'Medium', 'Low'].includes(priority);
}

app.get('/api/health', async (req, res) => {
  try {
    const result = await pool.query('SELECT NOW() AS now');
    res.json({ ok: true, db_time: result.rows[0].now });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.get('/api/complaints', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, customer_name, contact, insurer, assigned_officer, registration_number,
             make, model, category, priority, status, description, complaint_at,
             resolved_at, created_at, updated_at
      FROM complaints
      ORDER BY complaint_at DESC, created_at DESC
    `);
    res.json(result.rows.map(mapComplaint));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/complaints/:id', async (req, res) => {
  try {
    const complaintResult = await pool.query(`
      SELECT id, customer_name, contact, insurer, assigned_officer, registration_number,
             make, model, category, priority, status, description, complaint_at,
             resolved_at, created_at, updated_at
      FROM complaints
      WHERE id = $1
    `, [req.params.id]);

    if (!complaintResult.rows.length) {
      return res.status(404).json({ error: 'Complaint not found' });
    }

    const updatesResult = await pool.query(`
      SELECT id, complaint_id, status, note, updated_by, created_at
      FROM complaint_updates
      WHERE complaint_id = $1
      ORDER BY created_at ASC
    `, [req.params.id]);

    res.json({
      ...mapComplaint(complaintResult.rows[0]),
      updates: updatesResult.rows,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/complaints', async (req, res) => {
  const {
    customer_name,
    contact,
    insurer,
    assigned_officer,
    registration_number,
    make,
    model,
    complaint_at,
    category,
    priority,
    status,
    description,
    initial_note,
  } = req.body;

  if (!customer_name || !registration_number || !complaint_at || !category || !priority) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (!validatePriority(priority)) {
    return res.status(400).json({ error: 'Invalid priority' });
  }
  if (!validateStatus(status || 'Open')) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const effectiveStatus = status || 'Open';
    const resolvedAt = effectiveStatus === 'Resolved' ? new Date().toISOString() : null;

    const complaintResult = await client.query(`
      INSERT INTO complaints (
        customer_name, contact, insurer, assigned_officer, registration_number,
        make, model, category, priority, status, description, complaint_at, resolved_at
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING id, customer_name, contact, insurer, assigned_officer, registration_number,
                make, model, category, priority, status, description, complaint_at,
                resolved_at, created_at, updated_at
    `, [
      customer_name,
      contact || null,
      insurer || null,
      assigned_officer || null,
      registration_number,
      make || null,
      model || null,
      category,
      priority,
      effectiveStatus,
      description || null,
      complaint_at,
      resolvedAt,
    ]);

    const complaint = complaintResult.rows[0];

    await client.query(`
      INSERT INTO complaint_updates (complaint_id, status, note, updated_by)
      VALUES ($1, $2, $3, $4)
    `, [
      complaint.id,
      complaint.status,
      initial_note || 'Complaint logged',
      assigned_officer || 'System',
    ]);

    await client.query('COMMIT');
    res.status(201).json(mapComplaint(complaint));
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

app.post('/api/complaints/:id/updates', async (req, res) => {
  const { status, note, updated_by, assigned_officer } = req.body;

  if (!status || !validateStatus(status)) {
    return res.status(400).json({ error: 'Invalid or missing status' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const currentResult = await client.query(
      'SELECT * FROM complaints WHERE id = $1 FOR UPDATE',
      [req.params.id]
    );

    if (!currentResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Complaint not found' });
    }

    const current = currentResult.rows[0];
    let resolvedAt = current.resolved_at;

    if (status === 'Resolved' && !resolvedAt) {
      resolvedAt = new Date().toISOString();
    }
    if (status !== 'Resolved') {
      resolvedAt = null;
    }

    const updatedResult = await client.query(`
      UPDATE complaints
      SET status = $2,
          assigned_officer = $3,
          resolved_at = $4,
          updated_at = NOW()
      WHERE id = $1
      RETURNING id, customer_name, contact, insurer, assigned_officer, registration_number,
                make, model, category, priority, status, description, complaint_at,
                resolved_at, created_at, updated_at
    `, [
      req.params.id,
      status,
      assigned_officer || current.assigned_officer,
      resolvedAt,
    ]);

    await client.query(`
      INSERT INTO complaint_updates (complaint_id, status, note, updated_by)
      VALUES ($1, $2, $3, $4)
    `, [
      req.params.id,
      status,
      note || 'Status updated',
      updated_by || assigned_officer || 'System',
    ]);

    await client.query('COMMIT');
    res.json(mapComplaint(updatedResult.rows[0]));
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
