import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { roomApi } from '../api/roomApi';
import { getErrorMessage } from '../api/client';

export const useRooms = (params = {}) =>
  useQuery({
    queryKey: ['rooms', params],
    queryFn: () => roomApi.list(params),
    select: (data) => data?.rooms || [],
  });

export const useRoom = (roomId) =>
  useQuery({
    queryKey: ['room', roomId],
    queryFn: () => roomApi.detail(roomId),
    enabled: Boolean(roomId),
    select: (data) => data?.room || data,
  });

export const useCreateRoom = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: roomApi.create,
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['rooms'] });
      toast.success('Your listening room is ready');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });
};

export const useJoinRoom = () =>
  useMutation({
    mutationFn: ({ roomId, ...data }) => roomApi.join(roomId, data),
    onError: (error) => toast.error(getErrorMessage(error)),
  });
