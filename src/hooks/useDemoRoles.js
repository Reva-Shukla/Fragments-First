import { useEffect, useState } from 'react';
import { authApi } from '../api/client';

export function useDemoRoles() {
  const [roles, setRoles] = useState([]);
  useEffect(() => {
    let active = true;
    authApi.getDemoStatus().then(({ data }) => {
      if (active && data?.enabled && Array.isArray(data.allowed_roles)) {
        setRoles(data.allowed_roles);
      }
    }).catch(() => {
      if (active) setRoles([]);
    });
    return () => { active = false; };
  }, []);
  return roles;
}
