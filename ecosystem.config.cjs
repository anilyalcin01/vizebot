module.exports = {
  apps: [
    {
      name: 'vizebot',
      script: 'server.js',
      cwd: '/opt/vizebot',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '256M',
      env: { NODE_ENV: 'production' },
      error_file: '/root/.pm2/logs/vizebot-error.log',
      out_file:   '/root/.pm2/logs/vizebot-out.log',
    },
  ],
};
