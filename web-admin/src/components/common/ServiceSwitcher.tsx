import React from 'react';
import { useNavigate } from 'react-router-dom';

type Service = 'user' | 'company-admin' | 'platform-admin';

interface ServiceSwitcherProps {
  currentService?: Service;
  variant?: 'inline' | 'menu';
}

export const ServiceSwitcher: React.FC<ServiceSwitcherProps> = ({ currentService = 'user', variant = 'inline' }) => {
  const navigate = useNavigate();

  const services = [
    {
      id: 'user',
      label: 'User App',
      description: 'Nhân viên sử dụng ứng dụng',
      icon: 'person',
      loginPath: '/login',
    },
    {
      id: 'company-admin',
      label: 'Company Admin',
      description: 'Quản trị công ty',
      icon: 'business',
      loginPath: '/company-admin/login',
    },
    {
      id: 'platform-admin',
      label: 'Platform Admin',
      description: 'Quản trị nền tảng',
      icon: 'admin_panel_settings',
      loginPath: '/platform-admin/login',
    },
  ];

  if (variant === 'menu') {
    return (
      <div className="bg-white rounded-lg border border-slate-200 shadow-lg overflow-hidden">
        {services.map((service) => (
          <button
            key={service.id}
            onClick={() => navigate(service.loginPath)}
            className={`w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors border-b border-slate-100 last:border-0 ${
              currentService === service.id ? 'bg-blue-50' : ''
            }`}
          >
            <div className="flex items-start gap-3">
              <span className={`material-symbols-outlined text-[20px] ${currentService === service.id ? 'text-blue-600' : 'text-slate-500'}`}>
                {service.icon}
              </span>
              <div className="flex-1">
                <div className={`text-sm font-semibold ${currentService === service.id ? 'text-blue-600' : 'text-slate-900'}`}>
                  {service.label}
                </div>
                <div className="text-xs text-slate-500">{service.description}</div>
              </div>
              {currentService === service.id && (
                <span className="material-symbols-outlined text-blue-600">check_circle</span>
              )}
            </div>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="flex gap-2 flex-wrap">
      {services.map((service) => (
        <button
          key={service.id}
          onClick={() => navigate(service.loginPath)}
          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 ${
            currentService === service.id
              ? 'bg-blue-600 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
          title={service.description}
        >
          <span className="material-symbols-outlined text-[14px]">{service.icon}</span>
          {service.label}
        </button>
      ))}
    </div>
  );
};

export default ServiceSwitcher;
