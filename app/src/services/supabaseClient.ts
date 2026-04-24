import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://pummgziabdgoxyhjiybg.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB1bW1nemlhYmRnb3h5aGppeWJnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcwNTc5ODYsImV4cCI6MjA5MjYzMzk4Nn0.mlpZ2ezSgkO-5_R67f_MCdaLeYlhMkLeebCStOYpPmU';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
