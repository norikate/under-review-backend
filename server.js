// ============================================
// UNDER REVIEW - BACKEND API (UPDATED)
// ============================================

// ============================================
// SETUP INSTRUCTIONS
// ============================================
// .env file format:
/*
SUPABASE_URL=https://xxxxx.supabase.co
SUPABASE_ANON_KEY=eyJhbGc...
PORT=3001
*/

// ============================================
// IMPORTS
// ============================================
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

// ============================================
// INITIALIZE
// ============================================
const app = express();
const PORT = process.env.PORT || 3001;

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

app.use(cors());
app.use(express.json());

// ============================================
// HELPER FUNCTIONS
// ============================================

const getUser = async (req) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return null;
  
  const { data: { user }, error } = await supabase.auth.getUser(token);
  return error ? null : user;
};

// ============================================
// AUTHENTICATION ENDPOINTS
// ============================================

// Sign up new user
app.post('/api/auth/signup', async (req, res) => {
  const { email, password, username } = req.body;
  
  console.log('=== SIGNUP ATTEMPT ===');
  console.log('Email:', email);
  console.log('Username:', username);
  
  try {
    // Create auth user with metadata
    console.log('Step 1: Creating auth user...');
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          username: username,
        }
      }
    });
    
    console.log('Auth response:', { authData, authError });
    
    if (authError) {
      console.error('Auth error:', authError);
      throw authError;
    }
    
    if (!authData.user) {
      console.error('No user in auth data');
      throw new Error('User creation failed');
    }
    
    console.log('Step 2: User created, ID:', authData.user.id);
    
    // Wait a moment for auth to settle
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Create profile with username
    console.log('Step 3: Creating profile...');
    const { data: profileData, error: profileError } = await supabase
      .from('profiles')
      .upsert({
        id: authData.user.id,
        username: username,
        created_at: new Date().toISOString(),
        subscription_tier: 'free',
      }, {
        onConflict: 'id'
      })
      .select();
    
    console.log('Profile response:', { profileData, profileError });
    
    if (profileError) {
      console.error('Profile creation error:', profileError);
    }
    
    console.log('Step 4: Sending success response');
    res.json({
      success: true,
      user: authData.user,
      session: authData.session,
    });
    console.log('=== SIGNUP COMPLETE ===');
  } catch (error) {
    console.error('=== SIGNUP FAILED ===');
    console.error('Error type:', error.constructor.name);
    console.error('Error message:', error.message);
    console.error('Full error:', error);
    res.status(400).json({ error: error.message });
  }
});

// Sign in existing user
app.post('/api/auth/signin', async (req, res) => {
  const { email, password } = req.body;
  
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    
    if (error) throw error;
    
    res.json({
      success: true,
      user: data.user,
      session: data.session,
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Sign out
app.post('/api/auth/signout', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { error } = await supabase.auth.signOut();
  if (error) {
    return res.status(400).json({ error: error.message });
  }
  
  res.json({ success: true });
});

// ============================================
// ROLE ENDPOINTS
// ============================================

// Search roles with duplicate detection
app.get('/api/roles/search', async (req, res) => {
  const { query } = req.query;
  
  try {
    // Get roles with their confidence badges from the dashboard view
    const { data, error } = await supabase
      .from('role_dashboard')
      .select('id, full_role_name, company, role_title, location, created_at, total_applicants, confidence_badge')
      .ilike('full_role_name', `%${query}%`)
      .order('created_at', { ascending: false })
      .limit(20);
    
    if (error) throw error;
    
    res.json({ roles: data });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Check for duplicates before creating
app.get('/api/roles/check-duplicates', async (req, res) => {
  const { company, role_title, location } = req.query;
  
  try {
    // Exact match (company + title + location)
    const { data: exactMatch, error: exactError } = await supabase
      .from('roles')
      .select('*')
      .ilike('company', company)
      .ilike('role_title', role_title)
      .ilike('location', location || '')
      .limit(1);
    
    if (exactError) throw exactError;
    
    // Similar matches (company + title, different or no location)
    const { data: similarMatches, error: similarError } = await supabase
      .from('roles')
      .select('*')
      .ilike('company', company)
      .ilike('role_title', role_title)
      .limit(5);
    
    if (similarError) throw similarError;
    
    res.json({
      is_exact_duplicate: exactMatch && exactMatch.length > 0,
      exact_match: exactMatch?.[0] || null,
      similar_roles: similarMatches || [],
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Get single role with full dashboard stats
app.get('/api/roles/:id', async (req, res) => {
  const { id } = req.params;
  
  try {
    // Get role details
    const { data: role, error: roleError } = await supabase
      .from('roles')
      .select('*')
      .eq('id', id)
      .single();
    
    if (roleError) throw roleError;
    
    // Get dashboard stats from view
    const { data: stats, error: statsError } = await supabase
      .from('role_dashboard')
      .select('*')
      .eq('id', id)
      .single();
    
    if (statsError) throw statsError;
    
    res.json({ role, stats });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Create new role
app.post('/api/roles', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { company, role_title, location, job_url, description } = req.body;
  
  try {
    // First check for exact duplicate
    const { data: existing, error: checkError } = await supabase
      .from('roles')
      .select('id')
      .ilike('company', company)
      .ilike('role_title', role_title)
      .ilike('location', location || '')
      .limit(1);
    
    if (checkError) throw checkError;
    
    if (existing && existing.length > 0) {
      return res.status(409).json({ 
        error: 'This exact role already exists',
        existing_role_id: existing[0].id,
      });
    }
    
    // Create the role
    const { data, error } = await supabase
      .from('roles')
      .insert({
        company,
        role_title,
        location: location || null,
        job_url: job_url || null,
        description: description || null,
        created_by: user.id,
      })
      .select()
      .single();
    
    if (error) throw error;
    
    res.json({ role: data });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// ============================================
// APPLICATION TRACKING ENDPOINTS
// ============================================

// Get user's tracking status for a specific role
app.get('/api/tracking/role/:roleId', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { roleId } = req.params;
  
  try {
    const { data, error } = await supabase
      .from('applications')
      .select('*')
      .eq('user_id', user.id)
      .eq('role_id', roleId)
      .maybeSingle();
    
    if (error) throw error;
    
    res.json({ tracking: data });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Get all roles user is tracking
app.get('/api/tracking/user', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  try {
    const { data, error } = await supabase
      .from('applications')
      .select(`
        *,
        roles (*)
      `)
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });
    
    if (error) throw error;
    
    // Format the response
    const trackedRoles = data.map(app => ({
      application: {
        id: app.id,
        status: app.status,
        applied_at: app.applied_at,
        updated_at: app.updated_at,
      },
      role: app.roles,
    }));
    
    res.json({ tracked_roles: trackedRoles });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Start tracking a role (join the community)
app.post('/api/tracking', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { role_id, status = 'applied' } = req.body;
  
  try {
    const { data, error } = await supabase
      .from('applications')
      .insert({
        user_id: user.id,
        role_id,
        status,
      })
      .select()
      .single();
    
    if (error) throw error;
    
    res.json({ tracking: data });
  } catch (error) {
    // User already tracking this role
    if (error.code === '23505') {
      res.status(400).json({ error: 'You are already tracking this role' });
    } else {
      res.status(400).json({ error: error.message });
    }
  }
});

// Update tracking status
app.patch('/api/tracking/:id', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { id } = req.params;
  const { status } = req.body;
  
  // Validate status
  const validStatuses = [
    'applied',
    'recruiter_screen',
    'interviewing',
    'final_round',
    'offer',
    'rejected'
  ];
  
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  
  try {
    const { data, error } = await supabase
      .from('applications')
      .update({ status })
      .eq('id', id)
      .eq('user_id', user.id)
      .select()
      .single();
    
    if (error) throw error;
    
    res.json({ tracking: data });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Stop tracking a role
app.delete('/api/tracking/:id', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { id } = req.params;
  
  try {
    const { error } = await supabase
      .from('applications')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    
    if (error) throw error;
    
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// ============================================
// INSIGHT ENDPOINTS (The Review Room)
// ============================================

// Get insights for a role
app.get('/api/insights/role/:roleId', async (req, res) => {
  const { roleId } = req.params;
  const { type } = req.query;
  
  try {
    let query = supabase
      .from('insights')
      .select(`
        *,
        profiles!insights_author_id_fkey (username)
      `)
      .eq('role_id', roleId);
    
    if (type) {
      query = query.eq('insight_type', type);
    }
    
    const { data, error } = await query.order('created_at', { ascending: false });
    
    if (error) throw error;
    
    // Hide author info for anonymous posts
    const insights = data.map(insight => ({
      ...insight,
      author_username: insight.is_anonymous ? 'Anonymous' : insight.profiles?.username,
      profiles: undefined,
    }));
    
    res.json({ insights });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Post new insight
app.post('/api/insights', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { role_id, content, insight_type, is_anonymous = false } = req.body;
  
  // Validate insight_type
  const validTypes = [
    'timeline_update',
    'interview_question',
    'company_culture',
    'salary_info',
    'general'
  ];
  
  if (!validTypes.includes(insight_type)) {
    return res.status(400).json({ error: 'Invalid insight type' });
  }
  
  try {
    const { data, error } = await supabase
      .from('insights')
      .insert({
        role_id,
        author_id: user.id,
        content,
        insight_type,
        is_anonymous,
      })
      .select()
      .single();
    
    if (error) throw error;
    
    res.json({ insight: data });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Update insight
app.patch('/api/insights/:id', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { id } = req.params;
  const { content } = req.body;
  
  try {
    const { data, error } = await supabase
      .from('insights')
      .update({ content })
      .eq('id', id)
      .eq('author_id', user.id)
      .select()
      .single();
    
    if (error) throw error;
    
    res.json({ insight: data });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Delete insight
app.delete('/api/insights/:id', async (req, res) => {
  const user = await getUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const { id } = req.params;
  
  try {
    const { error } = await supabase
      .from('insights')
      .delete()
      .eq('id', id)
      .eq('author_id', user.id);
    
    if (error) throw error;
    
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// ============================================
// HEALTH CHECK
// ============================================
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    message: 'Under Review API is running',
    timestamp: new Date().toISOString(),
  });
});

// ============================================
// START SERVER
// ============================================
app.listen(PORT, () => {
  console.log(`🚀 Under Review API running on http://localhost:${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/api/health`);
  console.log(`\n📋 Available endpoints:`);
  console.log(`   Auth: /api/auth/signup, /api/auth/signin, /api/auth/signout`);
  console.log(`   Roles: /api/roles/search, /api/roles/:id, /api/roles`);
  console.log(`   Tracking: /api/tracking/role/:roleId, /api/tracking, /api/tracking/:id`);
  console.log(`   Insights: /api/insights/role/:roleId, /api/insights, /api/insights/:id`);
});